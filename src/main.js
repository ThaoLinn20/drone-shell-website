import * as THREE from 'three';
import { Clock } from './core/Clock.js';
import { CameraManager } from './core/CameraManager.js';
import { SceneManager } from './core/SceneManager.js';
import { Renderer } from './core/Renderer.js';
import { PostProcessingPipeline } from './core/PostProcessingPipeline.js';
import { FireworkSystem } from './systems/FireworkSystem.js';
import { TrailSystem } from './systems/TrailSystem.js';
import { CometSystem } from './systems/CometSystem.js';
import { SmokeSystem } from './systems/SmokeSystem.js';
import { SkyLightReactionSystem } from './systems/SkyLightReactionSystem.js';
import { FireworkSequencer } from './directors/FireworkSequencer.js';
import { ShowDirector } from './directors/ShowDirector.js';
import { AudioSystem } from './systems/AudioSystem.js';
import { YouTubeSyncManager } from './core/YouTubeSyncManager.js';
import fallbackShows from './config/fallbackShows.json';
import { renderingConfig } from './config/rendering.js';
import { translations, t, getAudioModalDesc } from './config/i18n.js';
import './style.css';

// ==========================================================================
// 1. Core WebGL ECS Setup & 3D Stage Background
// ==========================================================================

const clock = new Clock();
const renderer = new Renderer();
const cameraManager = new CameraManager();
const sceneManager = new SceneManager();

// Mount Renderer canvas to background canvas if exists, otherwise append
const existingCanvas = document.getElementById('bg-canvas');
if (existingCanvas && existingCanvas.parentNode) {
  existingCanvas.replaceWith(renderer.instance.domElement);
  renderer.instance.domElement.id = 'bg-canvas';
} else {
  renderer.instance.domElement.id = 'bg-canvas';
  document.body.prepend(renderer.instance.domElement);
}

// Particle & Physics Systems
const trailSystem = new TrailSystem(sceneManager.instance);
const smokeSystem = new SmokeSystem(sceneManager);
const fireworkSystem = new FireworkSystem(
  sceneManager.instance,
  trailSystem,
  smokeSystem
);
fireworkSystem.autoLaunchEnabled = true;
fireworkSystem.autoLaunchInterval = 1.6;

const skyLightReactionSystem = new SkyLightReactionSystem(sceneManager);
const cometSystem = new CometSystem(
  sceneManager.instance,
  trailSystem,
  smokeSystem
);

// Sequencer & Show Director for live choreography
const fireworkSequencer = new FireworkSequencer(fireworkSystem, cometSystem);
const showDirector = new ShowDirector(fireworkSequencer, fireworkSystem);
const audioSystem = new AudioSystem(cameraManager);
const youtubeSyncManager = new YouTubeSyncManager({
  containerId: 'youtube-companion-wrap',
  playerId: 'yt-player',
  titleElId: 'yt-companion-title'
});
let currentPlaybackMode = null; // 'local' | 'youtube' | 'silent' | null
let currentAudioOffset = 0;
let lastYtSyncTime = 0;

const postProcessing = renderingConfig?.post?.enabled
  ? new PostProcessingPipeline(
      renderer.instance,
      sceneManager.instance,
      cameraManager.instance,
      renderingConfig
    )
  : null;

if (postProcessing) {
  renderer.addResizeListener((width, height, pixelRatio) => {
    postProcessing.setSize(width, height, pixelRatio);
  });
}

// Camera targets per section (wide panoramic view for experience block)
const camTargets = {
  0: { pos: new THREE.Vector3(0, 22, 340), look: new THREE.Vector3(0, 95, 0) },  // Intro block
  1: { pos: new THREE.Vector3(0, 24, 330), look: new THREE.Vector3(0, 100, 0) }, // Features block
  2: { pos: new THREE.Vector3(0, 30, 300), look: new THREE.Vector3(0, 105, 0) }, // Experience block: dock visible
  3: { pos: new THREE.Vector3(0, 28, 360), look: new THREE.Vector3(0, 105, 0) }  // Community block
};

// When dock is closed with X button, camera angles up higher to fill viewport
const camTargetExperienceHidden = {
  pos: new THREE.Vector3(0, 22, 300),
  look: new THREE.Vector3(0, 145, 0)
};

let isDockHidden = false;

function updateExperienceCamera() {
  if (currentBlockIndex === 2) {
    currentCamTarget = isDockHidden ? camTargetExperienceHidden : camTargets[2];
  }
}

let currentCamTarget = camTargets[0];
let currentLookTarget = camTargets[0].look.clone();

if (cameraManager.instance) {
  cameraManager.instance.position.copy(camTargets[0].pos);
  cameraManager.instance.lookAt(camTargets[0].look);
}

// ==========================================================================
// 2. Full-Page Scroll Snap Controller (Wuthering Waves style)
// ==========================================================================

const snapContainer = document.getElementById('snap-container');
const pageBlocks = Array.from(document.querySelectorAll('.page-block'));
const navItems = Array.from(document.querySelectorAll('.nav-menu .nav-item'));
const sideDots = Array.from(document.querySelectorAll('.side-nav .side-dot'));

let currentBlockIndex = 0;
let isScrollLocked = false;
let scrollLockTimeout = null;

function setActiveIndicator(index) {
  currentBlockIndex = index;
  if (index === 2) {
    updateExperienceCamera();
  } else if (camTargets[index]) {
    currentCamTarget = camTargets[index];
  }

  navItems.forEach((btn, i) => {
    if (i === index) btn.classList.add('active');
    else btn.classList.remove('active');
  });

  sideDots.forEach((dot, i) => {
    if (i === index) dot.classList.add('active');
    else dot.classList.remove('active');
  });
}

function scrollToBlock(index) {
  if (index < 0 || index >= pageBlocks.length) return;
  
  isScrollLocked = true;
  clearTimeout(scrollLockTimeout);
  
  currentBlockIndex = index;
  setActiveIndicator(index);
  
  pageBlocks[index].scrollIntoView({ behavior: 'smooth', block: 'start' });

  scrollLockTimeout = setTimeout(() => {
    isScrollLocked = false;
  }, 750);
}

// Bind all data-scroll-to triggers
document.querySelectorAll('[data-scroll-to]').forEach((el) => {
  el.addEventListener('click', (e) => {
    e.preventDefault();
    const targetIdx = parseInt(el.getAttribute('data-scroll-to'), 10);
    scrollToBlock(targetIdx);
  });
});

// Wheel Snap Event Listener with inner-scroll delegation
window.addEventListener('wheel', (e) => {
  // Check if target is inside an internally scrollable container
  const scrollableParent = e.target.closest('.dock-content, .dock-shells-list, .dock-shows-list, .card-bullets');
  if (scrollableParent) {
    const isAtLeft = scrollableParent.scrollLeft === 0;
    const isAtRight = Math.ceil(scrollableParent.scrollLeft + scrollableParent.clientWidth) >= scrollableParent.scrollWidth;
    
    // If user is scrolling horizontally inside dock, don't hijack vertical snap
    if (e.deltaX !== 0 && ((e.deltaX < 0 && !isAtLeft) || (e.deltaX > 0 && !isAtRight))) {
      return;
    }
  }

  // Prevent default page scroll
  e.preventDefault();

  if (isScrollLocked) return;

  const threshold = 18;
  if (e.deltaY > threshold) {
    if (currentBlockIndex < pageBlocks.length - 1) {
      scrollToBlock(currentBlockIndex + 1);
    }
  } else if (e.deltaY < -threshold) {
    if (currentBlockIndex > 0) {
      scrollToBlock(currentBlockIndex - 1);
    }
  }
}, { passive: false });

// Keyboard navigation
window.addEventListener('keydown', (e) => {
  if (isScrollLocked) return;
  if (e.key === 'ArrowDown' || e.key === 'PageDown') {
    e.preventDefault();
    if (currentBlockIndex < pageBlocks.length - 1) {
      scrollToBlock(currentBlockIndex + 1);
    }
  } else if (e.key === 'ArrowUp' || e.key === 'PageUp') {
    e.preventDefault();
    if (currentBlockIndex > 0) {
      scrollToBlock(currentBlockIndex - 1);
    }
  }
});

// IntersectionObserver to sync indicators during smooth scrolling
const blockObserver = new IntersectionObserver(
  (entries) => {
    entries.forEach((entry) => {
      if (entry.isIntersecting && entry.intersectionRatio >= 0.5) {
        const idx = parseInt(entry.target.getAttribute('data-block-index'), 10);
        if (!isNaN(idx) && !isScrollLocked) {
          setActiveIndicator(idx);
        }
      }
    });
  },
  {
    root: snapContainer,
    threshold: [0.5]
  }
);

pageBlocks.forEach((block) => blockObserver.observe(block));

// ==========================================================================
// 3. Interactive Stage Click Trigger (Fire phao khi click vao bau troi)
// ==========================================================================

window.addEventListener('click', (event) => {
  if (audioSystem) audioSystem.resumeContext();
  const target = event.target;
  if (
    currentBlockIndex !== 2 ||
    (target &&
      (target.tagName === 'A' ||
        target.tagName === 'BUTTON' ||
        target.tagName === 'VIDEO' ||
        target.closest('a') ||
        target.closest('button') ||
        target.closest('video') ||
        target.closest('.experience-dock') ||
        target.closest('.intro-left-card') ||
        target.closest('.features-carousel-card') ||
        target.closest('.features-info-card') ||
        target.closest('.flow-card') ||
        target.closest('.navbar-fixed')))
  ) {
    return;
  }

  // Calculate normalized coordinate from click position
  const xRatio = event.clientX / window.innerWidth;
  const yRatio = 0.45 + Math.random() * 0.45;
  const zRatio = 0.3 + Math.random() * 0.4;

  if (fireworkSystem && typeof fireworkSystem.launchRandom === 'function') {
    fireworkSystem.launchRandom(null, {
      ratioX: xRatio,
      ratioY: yRatio,
      ratioZ: zRatio,
      sectorId: 'center'
    });
  }
});

// ==========================================================================
// 4. Experience Dock Controllers (Tabs & Shell/Show Selectors)
// ==========================================================================

const tabShows = document.getElementById('tab-shows');
const tabBigShell = document.getElementById('tab-big-shell');
const tabSmallShell = document.getElementById('tab-small-shell');

const dockShowsView = document.getElementById('dock-shows-view');
const dockShellsView = document.getElementById('dock-shells-view');

const stageStatusText = document.getElementById('stage-status-text');
if (stageStatusText) {
  const syncStatusTitle = () => {
    stageStatusText.title = stageStatusText.textContent || '';
  };
  const statusObserver = new MutationObserver(syncStatusTitle);
  statusObserver.observe(stageStatusText, { childList: true, characterData: true, subtree: true });
  syncStatusTitle();
}
const showTimeDisplay = document.getElementById('show-time-display');
const btnStopShow = document.getElementById('btn-stop-show');
const btnFireRandom = document.getElementById('btn-fire-random');

let currentActiveShowCard = null;
let showDurationTotal = 0;

const isViRoute =
  typeof window !== 'undefined' && /^\/vi(\/|$)/.test(window.location.pathname);
const pageDefaultLang = isViRoute
  ? 'vi'
  : document.documentElement.lang && translations[document.documentElement.lang]
    ? document.documentElement.lang
    : 'en';
const savedLang =
  typeof localStorage !== 'undefined'
    ? localStorage.getItem('fdshow_web_lang')
    : null;
let currentLang =
  !isViRoute && (savedLang === 'ja' || savedLang === 'zh')
    ? savedLang
    : pageDefaultLang;

function formatTime(seconds) {
  const s = Math.max(0, Math.floor(seconds || 0));
  const m = Math.floor(s / 60);
  const remS = s % 60;
  return `${m < 10 ? '0' : ''}${m}:${remS < 10 ? '0' : ''}${remS}`;
}

// Timeline Scrubber DOM & State
const dockScrubberBar = document.getElementById('dock-scrubber-bar');
const scrubberTrackWrap = document.getElementById('scrubber-track-wrap');
const scrubberTrack = document.getElementById('scrubber-track');
const scrubberProgress = document.getElementById('scrubber-progress');
const scrubberThumb = document.getElementById('scrubber-thumb');
const scrubberTooltip = document.getElementById('scrubber-tooltip');
const scrubberTimeCurrent = document.getElementById('scrubber-time-current');
const scrubberTimeTotal = document.getElementById('scrubber-time-total');

let isScrubbing = false;
let scrubbedTime = 0;
let lastThrottledSeekTime = 0;

function updateScrubberUI(currentTime, totalTime) {
  if (isScrubbing) return;
  const validTotal = Math.max(0, totalTime || 0);
  const validCurrent = Math.min(validTotal, Math.max(0, currentTime || 0));
  const pct = validTotal > 0 ? (validCurrent / validTotal) * 100 : 0;

  if (scrubberProgress) scrubberProgress.style.width = `${pct}%`;
  if (scrubberThumb) scrubberThumb.style.left = `${pct}%`;
  if (scrubberTimeCurrent) scrubberTimeCurrent.textContent = formatTime(validCurrent);
  if (scrubberTimeTotal) scrubberTimeTotal.textContent = formatTime(validTotal);
}

function getScrubberRatio(e) {
  if (!scrubberTrack) return 0;
  const rect = scrubberTrack.getBoundingClientRect();
  const clientX = e.clientX ?? (e.touches && e.touches[0] ? e.touches[0].clientX : 0);
  return Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
}

function updateScrubberVisual(ratio, time) {
  const pct = ratio * 100;
  if (scrubberProgress) scrubberProgress.style.width = `${pct}%`;
  if (scrubberThumb) scrubberThumb.style.left = `${pct}%`;
  if (scrubberTimeCurrent) scrubberTimeCurrent.textContent = formatTime(time);
  if (showTimeDisplay) {
    showTimeDisplay.textContent = `${formatTime(time)} / ${formatTime(showDurationTotal)}`;
  }
}

async function ensureShowLoadedForScrubbing() {
  if (showDurationTotal > 0 && showDirector.scriptConfig && showDirector.scriptConfig.length > 0) {
    return true;
  }
  const firstCard = document.querySelector('.dock-show-item');
  if (firstCard && typeof startShow === 'function') {
    startShow(firstCard, null, true);
    await new Promise((r) => setTimeout(r, 180));
    return true;
  }
  return false;
}

if (scrubberTrackWrap) {
  scrubberTrackWrap.addEventListener('pointermove', (e) => {
    const ratio = getScrubberRatio(e);
    const hoverTime = ratio * (showDurationTotal || 0);

    if (scrubberTooltip) {
      const rect = scrubberTrackWrap.getBoundingClientRect();
      const clientX = e.clientX ?? 0;
      const offsetX = Math.max(12, Math.min(rect.width - 12, clientX - rect.left));
      scrubberTooltip.style.left = `${offsetX}px`;
      scrubberTooltip.textContent = formatTime(hoverTime);
    }

    if (isScrubbing) {
      scrubbedTime = hoverTime;
      updateScrubberVisual(ratio, scrubbedTime);

      const now = performance.now();
      if (now - lastThrottledSeekTime > 75) {
        if (showDirector && (showDirector.isPlaying || showDirector.scriptConfig)) {
          showDirector.seek(scrubbedTime);
          if (currentPlaybackMode === 'youtube' && youtubeSyncManager) {
            youtubeSyncManager.seekTo(scrubbedTime);
          }
        }
        lastThrottledSeekTime = now;
      }
    }
  });

  scrubberTrackWrap.addEventListener('pointerdown', async (e) => {
    e.stopPropagation();
    e.preventDefault();

    await ensureShowLoadedForScrubbing();

    isScrubbing = true;
    scrubberTrackWrap.classList.add('is-dragging');
    try {
      scrubberTrackWrap.setPointerCapture(e.pointerId);
    } catch (_) {}

    const ratio = getScrubberRatio(e);
    scrubbedTime = ratio * (showDurationTotal || 0);
    updateScrubberVisual(ratio, scrubbedTime);

    if (showDirector && (showDirector.isPlaying || showDirector.scriptConfig)) {
      showDirector.seek(scrubbedTime);
      if (currentPlaybackMode === 'youtube' && youtubeSyncManager) {
        youtubeSyncManager.seekTo(scrubbedTime);
      }
    }
    
  });

  const onPointerEnd = (e) => {
    if (!isScrubbing) return;
    isScrubbing = false;
    scrubberTrackWrap.classList.remove('is-dragging');
    try {
      if (scrubberTrackWrap.hasPointerCapture(e.pointerId)) {
        scrubberTrackWrap.releasePointerCapture(e.pointerId);
      }
    } catch (_) {}

    if (showDirector && (showDirector.isPlaying || showDirector.scriptConfig)) {
      showDirector.seek(scrubbedTime);
      if (currentPlaybackMode === 'youtube' && youtubeSyncManager) {
        youtubeSyncManager.seekTo(scrubbedTime);
      }
      if (!showDirector.isPlaying && currentActiveShowCard) {
        showDirector.play();
        if (currentPlaybackMode === 'youtube' && youtubeSyncManager) {
          youtubeSyncManager.play();
        }
      }
    }
    
  };

  scrubberTrackWrap.addEventListener('pointerup', onPointerEnd);
  scrubberTrackWrap.addEventListener('pointercancel', onPointerEnd);
}

function stopCurrentShow() {
  if (showDirector) {
    showDirector.stop();
  }
  if (youtubeSyncManager) {
    youtubeSyncManager.stop();
  }
  currentPlaybackMode = null;
  if (currentActiveShowCard) {
    currentActiveShowCard.classList.remove('active-show');
    const btn = currentActiveShowCard.querySelector('.btn-dock-play');
    if (btn) btn.textContent = t('btn_play_show', currentLang);
    currentActiveShowCard = null;
  }
  showDurationTotal = 0;
  if (showTimeDisplay) showTimeDisplay.textContent = '00:00 / 00:00';
  updateScrubberUI(0, 0);
  if (stageStatusText) stageStatusText.textContent = t('status_ready', currentLang);
  
  fireworkSystem.autoLaunchEnabled = true;
  
  showDock();
  if (skyHint) skyHint.style.opacity = '1';
}

if (btnStopShow) {
  btnStopShow.addEventListener('click', (e) => {
    e.stopPropagation();
    stopCurrentShow();
  });
}

if (btnFireRandom) {
  btnFireRandom.addEventListener('click', (e) => {
    e.stopPropagation();
    if (audioSystem) audioSystem.resumeContext();
    if (fireworkSystem && typeof fireworkSystem.launchRandom === 'function') {
      fireworkSystem.launchRandom(null, {
        ratioX: 0.15 + Math.random() * 0.7,
        ratioY: 0.45 + Math.random() * 0.45,
        ratioZ: 0.3 + Math.random() * 0.4,
        sectorId: 'center'
      });
      if (stageStatusText) stageStatusText.textContent = t('status_fire_random', currentLang);
    }
  });
}

// Sound Mute / Unmute Toggle Button (Top Navbar & Experience Dock)
const btnNavSound = document.getElementById('btn-nav-sound');
const btnToggleSound = document.getElementById('btn-toggle-sound');
const savedSoundPref =
  typeof localStorage !== 'undefined'
    ? localStorage.getItem('fdshow_sound_muted')
    : null;
const isDefaultMuted = savedSoundPref !== null ? savedSoundPref === 'true' : true;

if (audioSystem) {
  audioSystem.setMuted(isDefaultMuted);
}

function updateSoundButtonUI() {
  if (!audioSystem) return;
  const isMuted = audioSystem.muted;

  if (btnNavSound) {
    if (isMuted) {
      btnNavSound.classList.add('is-muted');
      btnNavSound.title = t('nav_sound_on', currentLang);
    } else {
      btnNavSound.classList.remove('is-muted');
      btnNavSound.title = t('nav_sound_off', currentLang);
    }
  }

  if (btnToggleSound) {
    if (isMuted) {
      btnToggleSound.classList.add('is-muted');
      btnToggleSound.textContent = t('btn_sound_off', currentLang);
    } else {
      btnToggleSound.classList.remove('is-muted');
      btnToggleSound.textContent = t('btn_sound_on', currentLang);
    }
  }
}

function handleToggleSound(e) {
  if (e) e.stopPropagation();
  if (audioSystem) {
    audioSystem.resumeContext();
    const isMuted = audioSystem.toggleMute();
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem('fdshow_sound_muted', isMuted ? 'true' : 'false');
    }
    updateSoundButtonUI();
    if (youtubeSyncManager) {
      youtubeSyncManager.setMuted(isMuted);
    }
    if (stageStatusText) {
      stageStatusText.textContent = isMuted
        ? t('status_sound_muted', currentLang)
        : t('status_sound_enabled', currentLang);
    }
  }
}

if (btnNavSound) {
  btnNavSound.addEventListener('click', handleToggleSound);
}

if (btnToggleSound) {
  btnToggleSound.addEventListener('click', handleToggleSound);
}

updateSoundButtonUI();

// Helper: Download script file as JSON blob
async function downloadScriptFile(scriptUrl, filename, triggerBtn = null) {
  try {
    if (triggerBtn) {
      triggerBtn.style.pointerEvents = 'none';
      triggerBtn.style.opacity = '0.6';
    }

    const res = await fetch(scriptUrl);
    if (!res.ok) throw new Error(`Fetch failed: ${res.status}`);
    const blob = await res.blob();
    const blobUrl = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = blobUrl;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(blobUrl), 1000);
  } catch (err) {
    console.warn('Fallback opening script:', err);
    window.open(scriptUrl, '_blank');
  } finally {
    if (triggerBtn) {
      triggerBtn.style.pointerEvents = '';
      triggerBtn.style.opacity = '';
    }
  }
}

let currentShellCategory = null;

// Render Shell Chips for Big/Small shell modes
function renderShellChips(category) {
  if (!dockShellsView) return;
  currentShellCategory = category;
  dockShellsView.innerHTML = '';

  const count = category === 'big' ? 10 : 26;
  const folder = category === 'big' ? 'big-shell' : 'small-shell';

  for (let i = 1; i <= count; i++) {
    const chip = document.createElement('div');
    chip.className = 'shell-chip';
    chip.dataset.path = `${import.meta.env.BASE_URL}scripts/fireworks/${folder}/shell${i}.json`;
    chip.dataset.filename = `${folder}-shell${i}.json`;

    const label = document.createElement('span');
    label.className = 'shell-chip-label';
    label.textContent = category === 'big' ? `${t('shell_big_label', currentLang)} ${i}` : `S-${i}`;
    label.title = `${t('shell_chip_title', currentLang)} ${folder}/shell${i}.json`;

    const dlBtn = document.createElement('button');
    dlBtn.type = 'button';
    dlBtn.className = 'shell-chip-download';
    dlBtn.title = `${t('btn_download_script_title', currentLang)} (${folder}/shell${i}.json)`;
    dlBtn.setAttribute('aria-label', `${t('btn_download_script_title', currentLang)}`);
    dlBtn.innerHTML = `
      <svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
        <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path>
        <polyline points="7 10 12 15 17 10"></polyline>
        <line x1="12" y1="15" x2="12" y2="3"></line>
      </svg>
    `;

    dlBtn.addEventListener('click', async (e) => {
      e.stopPropagation();
      await downloadScriptFile(chip.dataset.path, chip.dataset.filename, dlBtn);
    });

    chip.appendChild(label);
    chip.appendChild(dlBtn);

    chip.addEventListener('click', async (e) => {
      e.stopPropagation();
      chip.classList.add('firing');
      setTimeout(() => chip.classList.remove('firing'), 500);

      const filePath = chip.dataset.path;
      if (stageStatusText) {
        const typeLabel = category === 'big' ? t('tab_big_shell', currentLang) : t('tab_small_shell', currentLang);
        stageStatusText.textContent = t('status_firing', currentLang, { type: typeLabel, index: i });
      }

      try {
        const res = await fetch(filePath);
        if (!res.ok) throw new Error(`Failed to fetch ${filePath}`);
        const data = await res.json();

        if (Array.isArray(data)) {
          const success = showDirector.previewEvents(data);
          if (!success) {
            data.forEach((evt) => showDirector.executeEvent(evt));
          }
        } else if (data && typeof data === 'object') {
          showDirector.executeEvent(data);
        } else {
          fireworkSystem.launchRandom(null, { sectorId: 'center' });
        }
      } catch (err) {
        console.warn('Could not launch shell script:', err);
        fireworkSystem.launchRandom(null, { sectorId: 'center' });
      }
    });

    dockShellsView.appendChild(chip);
  }
}

// Switch between Dock Views (Shows, Big Shell, Small Shell)
function switchDockView(mode) {
  [tabShows, tabBigShell, tabSmallShell].forEach((tab) => {
    if (tab && tab.dataset.mode === mode) tab.classList.add('active');
    else if (tab) tab.classList.remove('active');
  });

  if (mode === 'shows') {
    dockShowsView.classList.add('active');
    dockShellsView.classList.remove('active');
  } else {
    dockShowsView.classList.remove('active');
    dockShellsView.classList.add('active');
    renderShellChips(mode);
  }
}

if (tabShows) tabShows.addEventListener('click', () => switchDockView('shows'));
if (tabBigShell) tabBigShell.addEventListener('click', () => switchDockView('big'));
if (tabSmallShell) tabSmallShell.addEventListener('click', () => switchDockView('small'));

// ==========================================================================
// Local Audio Binding and Copyright-Compliant Show Director
// ==========================================================================

const audioModalBackdrop = document.getElementById('audio-modal-backdrop');
const btnAudioModalClose = document.getElementById('btn-audio-modal-close');
const btnModalPlayYouTube = document.getElementById('btn-modal-play-youtube');
const btnModalChooseFile = document.getElementById('btn-modal-choose-file');
const btnModalPlaySilent = document.getElementById('btn-modal-play-silent');
const localAudioInput = document.getElementById('local-audio-input');
const btnImportAudio = document.getElementById('btn-import-audio');
const audioModalTitle = document.getElementById('audio-modal-title');
const audioModalDesc = document.getElementById('audio-modal-desc');

const btnYtToggleMini = document.getElementById('btn-yt-toggle-mini');
const ytCompanionWrap = document.getElementById('youtube-companion-wrap');
if (btnYtToggleMini && ytCompanionWrap) {
  btnYtToggleMini.addEventListener('click', (e) => {
    e.stopPropagation();
    ytCompanionWrap.classList.toggle('minimized');
    btnYtToggleMini.innerHTML = ytCompanionWrap.classList.contains('minimized') ? '+' : '&ndash;';
  });
}

let pendingShowCard = null;
const loadedAudioMap = new Map(); // folder -> { blobUrl, fileName }

function openAudioModal(card) {
  pendingShowCard = card;
  const showName = card.querySelector('.item-title')?.textContent || 'Show';
  const audioFile = card.dataset.audio || '';
  const youtubeId = card.dataset.youtubeId;

  if (btnModalPlayYouTube) {
    btnModalPlayYouTube.style.display = youtubeId ? 'block' : 'none';
  }

  if (audioModalTitle) {
    audioModalTitle.textContent = showName;
  }
  if (audioModalDesc) {
    audioModalDesc.innerHTML = getAudioModalDesc(showName, audioFile, currentLang);
  }
  if (audioModalBackdrop) {
    audioModalBackdrop.classList.add('is-open');
  }
}

function closeAudioModal() {
  if (audioModalBackdrop) {
    audioModalBackdrop.classList.remove('is-open');
  }
}

if (btnAudioModalClose) {
  btnAudioModalClose.addEventListener('click', () => {
    closeAudioModal();
    pendingShowCard = null;
  });
}

if (audioModalBackdrop) {
  audioModalBackdrop.addEventListener('click', (e) => {
    if (e.target === audioModalBackdrop) {
      closeAudioModal();
      pendingShowCard = null;
    }
  });
}

if (btnModalPlayYouTube) {
  btnModalPlayYouTube.addEventListener('click', () => {
    closeAudioModal();
    if (pendingShowCard) {
      startShow(pendingShowCard, null, false, true);
    }
  });
}

if (btnModalPlaySilent) {
  btnModalPlaySilent.addEventListener('click', () => {
    closeAudioModal();
    if (pendingShowCard) {
      startShow(pendingShowCard, null, true, false);
    }
  });
}

if (btnModalChooseFile) {
  btnModalChooseFile.addEventListener('click', () => {
    if (localAudioInput) {
      localAudioInput.click();
    }
  });
}

if (btnImportAudio) {
  btnImportAudio.addEventListener('click', (e) => {
    e.stopPropagation();
    pendingShowCard = currentActiveShowCard || showItems[0];
    if (localAudioInput) {
      localAudioInput.click();
    }
  });
}

if (localAudioInput) {
  localAudioInput.addEventListener('change', (e) => {
    const file = e.target.files && e.target.files[0];
    if (file) {
      const blobUrl = URL.createObjectURL(file);
      const card = pendingShowCard || currentActiveShowCard || showItems[0];
      const folder = card ? card.dataset.folder : 'secret-base';
      loadedAudioMap.set(folder, { blobUrl, fileName: file.name });
      closeAudioModal();
      if (card) {
        startShow(card, blobUrl, false);
      }
    }
  });
}

async function startShow(card, useBlobUrl = null, isSilent = false, useYouTube = false) {
  stopCurrentShow();

  const folder = card.dataset.folder;
  const scriptFile = card.dataset.script;
  const showName = card.querySelector('.item-title')?.textContent || folder;
  const youtubeId = card.dataset.youtubeId;
  const audioOffset = Number(card.dataset.audioOffset) || 0;
  const isBlob = card.dataset.isBlob === 'true';
  const scriptUrl = isBlob
    ? `${import.meta.env.BASE_URL}.netlify/functions/shows?id=${card.dataset.blobId}`
    : `${import.meta.env.BASE_URL}scripts/shows/${folder}/${scriptFile}`;

  const shouldPlayYouTube = useYouTube || (!isSilent && !useBlobUrl && !loadedAudioMap.has(folder) && Boolean(youtubeId));

  if (stageStatusText) {
    stageStatusText.textContent = shouldPlayYouTube
      ? `Đang kết nối nhạc từ YouTube: ${showName}...`
      : t('status_loading', currentLang, { name: showName });
  }

  try {
    let res = await fetch(scriptUrl);
    if (!res.ok && scriptFile === 'secret-base-trial-v7.json') {
      res = await fetch(`${import.meta.env.BASE_URL}scripts/shows/${folder}/secret-base.json`);
    }
    if (!res.ok) throw new Error(`Failed to fetch show script: ${scriptUrl}`);
    const scriptData = await res.json();

    const effectiveBlob = !shouldPlayYouTube
      ? (useBlobUrl || (loadedAudioMap.has(folder) ? loadedAudioMap.get(folder).blobUrl : null))
      : null;

    showDurationTotal = 0;
    scriptData.forEach((evt) => {
      if (evt.type === 'audio') {
        if (effectiveBlob) {
          evt._blobUrl = effectiveBlob;
        } else {
          evt._blobUrl = null;
          evt.url = null;
        }
      }
      const end = (evt.time || 0) + (evt.duration || 0);
      if (end > showDurationTotal) showDurationTotal = end;
    });

    fireworkSystem.autoLaunchEnabled = false;
    updateScrubberUI(0, showDurationTotal);

    showDirector.loadScript(scriptData);

    card.classList.add('active-show');
    const playBtn = card.querySelector('.btn-dock-play');
    if (playBtn) playBtn.textContent = t('btn_playing_show', currentLang);
    currentActiveShowCard = card;

    if (shouldPlayYouTube && youtubeId) {
      currentPlaybackMode = 'youtube';
      currentAudioOffset = audioOffset;

      await youtubeSyncManager.loadAndPlay({
        videoId: youtubeId,
        startOffset: audioOffset,
        title: showName,
        callbacks: {
          onPlaying: (showTime) => {
            if (!showDirector.isPlaying) {
              showDirector.seek(showTime);
              showDirector.play();
              if (skyHint) skyHint.style.opacity = '0';
              if (stageStatusText) {
                stageStatusText.textContent = `Đang phát show kèm nhạc YouTube: ${showName}`;
              }
            }
          },
          onPaused: () => {
            if (showDirector.isPlaying) {
              showDirector.pause();
            }
          },
          onBuffering: () => {
            if (showDirector.isPlaying) {
              showDirector.pause();
            }
            if (stageStatusText) {
              stageStatusText.textContent = `Đang đệm âm thanh YouTube (${showName})...`;
            }
          },
          onEnded: () => {
            stopCurrentShow();
          },
          onError: (err) => {
            console.warn('YouTube playback error, playing silent:', err);
            if (stageStatusText) {
              stageStatusText.textContent = `YouTube không thể phát. Đang xem pháo hoa không nhạc...`;
            }
            currentPlaybackMode = 'silent';
            showDirector.play();
          }
        }
      });
    } else {
      currentPlaybackMode = effectiveBlob ? 'local' : 'silent';
      showDirector.play();
      if (skyHint) skyHint.style.opacity = '0';

      if (stageStatusText) {
        stageStatusText.textContent = effectiveBlob
          ? t('status_playing_music', currentLang, { name: showName })
          : t('status_playing_3d', currentLang, { name: showName });
      }
    }
  } catch (err) {
    console.error('Error starting show:', err);
    if (stageStatusText) stageStatusText.textContent = t('status_error', currentLang, { msg: err.message });
    fireworkSystem.autoLaunchEnabled = true;
  }
}

// Dynamic Shows Renderer & Netlify Blobs Hydration
let currentShowsList = [...fallbackShows];

function renderShowsList(showsList) {
  if (!dockShowsView) return;
  dockShowsView.innerHTML = '';
  currentShowsList = showsList;

  showsList.forEach((show) => {
    const card = document.createElement('div');
    card.className = 'dock-show-item';
    card.dataset.showKey = show.id;
    card.dataset.folder = show.folder || '';
    card.dataset.script = show.script || '';
    card.dataset.audio = show.audio || '';
    card.dataset.youtubeId = show.youtubeId || '';
    card.dataset.audioOffset = show.audioOffset !== undefined ? show.audioOffset : 0;
    if (show.isRemoteBlob) {
      card.dataset.isBlob = 'true';
      card.dataset.blobId = show.id;
    }

    const itemText = document.createElement('div');
    itemText.className = 'item-text';

    const itemTitle = document.createElement('span');
    itemTitle.className = 'item-title';
    itemTitle.textContent = show.title;

    const itemSub = document.createElement('span');
    itemSub.className = 'item-sub';
    itemSub.textContent = show.sub || (show.duration ? `${Math.floor(show.duration / 60)}m${show.duration % 60}s` : '');

    itemText.appendChild(itemTitle);
    itemText.appendChild(itemSub);

    const itemActions = document.createElement('div');
    itemActions.className = 'dock-item-actions';

    const playBtn = document.createElement('button');
    playBtn.className = 'btn-dock-play';
    playBtn.textContent = (currentActiveShowCard && currentActiveShowCard.dataset.showKey === show.id && (showDirector.isPlaying || currentPlaybackMode === 'youtube'))
      ? t('btn_playing_show', currentLang)
      : t('btn_play_show', currentLang);

    playBtn.addEventListener('click', async (e) => {
      e.stopPropagation();

      if (card === currentActiveShowCard && (showDirector.isPlaying || currentPlaybackMode === 'youtube')) {
        stopCurrentShow();
        return;
      }

      const folder = card.dataset.folder;
      if (folder && loadedAudioMap.has(folder)) {
        startShow(card, loadedAudioMap.get(folder).blobUrl, false, false);
        return;
      }

      const youtubeId = card.dataset.youtubeId;
      if (youtubeId) {
        startShow(card, null, false, true);
        return;
      }

      openAudioModal(card);
    });

    const downloadBtn = document.createElement('button');
    downloadBtn.className = 'btn-dock-download';
    downloadBtn.title = t('btn_download_script_title', currentLang);
    downloadBtn.setAttribute('aria-label', t('btn_download_script_title', currentLang));
    downloadBtn.innerHTML = `
      <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
        <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path>
        <polyline points="7 10 12 15 17 10"></polyline>
        <line x1="12" y1="15" x2="12" y2="3"></line>
      </svg>
    `;

    downloadBtn.addEventListener('click', async (e) => {
      e.stopPropagation();
      if (show.isRemoteBlob) {
        const scriptUrl = `${import.meta.env.BASE_URL}.netlify/functions/shows?id=${show.id}`;
        await downloadScriptFile(scriptUrl, `${show.id}.json`, downloadBtn);
      } else {
        const folder = card.dataset.folder;
        const scriptFile = card.dataset.script;
        if (!folder || !scriptFile) return;

        const scriptUrl = `${import.meta.env.BASE_URL}scripts/shows/${folder}/${scriptFile}`;
        await downloadScriptFile(scriptUrl, scriptFile, downloadBtn);
      }
    });

    itemActions.appendChild(playBtn);
    itemActions.appendChild(downloadBtn);

    card.appendChild(itemText);
    card.appendChild(itemActions);

    dockShowsView.appendChild(card);
  });

  if (tabShows) {
    tabShows.textContent = `${t('tab_shows', currentLang).split('(')[0].trim()} (${showsList.length})`;
  }
}

async function loadAndRenderShows() {
  let showsList = [...fallbackShows];
  try {
    let res = await fetch(`${import.meta.env.BASE_URL}.netlify/functions/shows`, { cache: 'no-cache' });
    if (!res.ok || !(res.headers.get('content-type') || '').includes('application/json')) {
      res = await fetch(`${import.meta.env.BASE_URL}api/shows`, { cache: 'no-cache' });
    }
    if (res.ok && (res.headers.get('content-type') || '').includes('application/json')) {
      const data = await res.json();
      if (data && Array.isArray(data.shows) && data.shows.length > 0) {
        const blobShows = data.shows.map((s) => ({
          ...s,
          isRemoteBlob: true
        }));
        const merged = [...blobShows];
        fallbackShows.forEach((fb) => {
          if (!merged.some((m) => m.id === fb.id)) {
            merged.push(fb);
          }
        });
        showsList = merged;
      }
    }
  } catch (_) {
    // Keep fallbackShows on network error
  }
  renderShowsList(showsList);
}

loadAndRenderShows();

// ==========================================================================
// 5. Language Switcher (VI / EN)
// ==========================================================================

// (currentLang is initialized above)

function applyLanguage(lang) {
  currentLang = translations[lang] ? lang : pageDefaultLang;
  if (typeof localStorage !== 'undefined') {
    localStorage.setItem('fdshow_web_lang', currentLang);
  }

  const langLabel = document.getElementById('lang-label');
  if (langLabel) {
    langLabel.textContent = currentLang.toUpperCase();
  }
  const langBadge = document.getElementById('lang-mini-badge');
  if (langBadge) {
    langBadge.textContent = currentLang.toUpperCase();
  }

  document.querySelectorAll('.lang-option-btn').forEach((btn) => {
    if (btn.dataset.lang === currentLang) {
      btn.classList.add('active');
    } else {
      btn.classList.remove('active');
    }
  });

  // 1. Update textContent for elements with data-i18n
  document.querySelectorAll('[data-i18n]').forEach((el) => {
    const key = el.dataset.i18n;
    const translated = t(key, currentLang);
    if (translated && translated !== key) {
      el.textContent = translated;
    }
  });

  // 2. Update title for elements with data-i18n-title
  document.querySelectorAll('[data-i18n-title]').forEach((el) => {
    const key = el.dataset.i18nTitle;
    const translated = t(key, currentLang);
    if (translated && translated !== key) {
      el.title = translated;
    }
  });

  // 3. Update play buttons on show items
  document.querySelectorAll('.dock-show-item').forEach((item) => {
    const playBtn = item.querySelector('.btn-dock-play');
    if (playBtn) {
      const isCurrentActive = item.classList.contains('active-show');
      playBtn.textContent = isCurrentActive ? t('btn_playing_show', currentLang) : t('btn_play_show', currentLang);
    }
  });

  // 4. Update status text if it is in default ready state
  if (stageStatusText && (!showDirector || !showDirector.isPlaying)) {
    stageStatusText.textContent = t('status_ready', currentLang);
  }

  // 5. Update audio modal if open
  if (pendingShowCard) {
    const showName = pendingShowCard.querySelector('.item-title')?.textContent || 'Show';
    const audioFile = pendingShowCard.dataset.audio || '';
    if (audioModalDesc) {
      audioModalDesc.innerHTML = getAudioModalDesc(showName, audioFile, currentLang);
    }
  }

  // 6. Re-render shell chips if shell view is currently open
  if (currentShellCategory && dockShellsView && dockShellsView.classList.contains('active')) {
    renderShellChips(currentShellCategory);
  }

  // 7. Re-render shows list for updated button language
  if (dockShowsView && dockShowsView.classList.contains('active')) {
    renderShowsList(currentShowsList);
  }

  document.documentElement.lang = currentLang;
  updateSoundButtonUI();
}

// Apply active language on page load
applyLanguage(currentLang);

// Language Option Click Handler
document.querySelectorAll('.lang-option-btn').forEach((btn) => {
  btn.addEventListener('click', (e) => {
    e.stopPropagation();
    const lang = btn.dataset.lang;
    const isRouteLink = btn.tagName === 'A' && btn.getAttribute('href');
    if (isRouteLink) {
      const targetUrl = new URL(btn.getAttribute('href'), window.location.origin);
      const currentPath = window.location.pathname.replace(/\/index\.html$/, '/');
      const targetPath = targetUrl.pathname.replace(/\/index\.html$/, '/');
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem('fdshow_web_lang', lang);
      }
      if (currentPath !== targetPath) {
        return;
      }
      e.preventDefault();
    }
    applyLanguage(lang);
    document.querySelectorAll('.nav-dropdown-wrap').forEach((wrap) => {
      wrap.classList.remove('is-open');
    });
  });
});

// Click toggling for mobile / touch devices
const wrapNavCommunity = document.getElementById('wrap-nav-community');
const btnNavCommunity = document.getElementById('btn-nav-community');
if (btnNavCommunity && wrapNavCommunity) {
  btnNavCommunity.addEventListener('click', (e) => {
    e.stopPropagation();
    wrapNavCommunity.classList.toggle('is-open');
    const wrapLang = document.getElementById('wrap-nav-lang');
    if (wrapLang) wrapLang.classList.remove('is-open');
  });
}

const wrapNavLang = document.getElementById('wrap-nav-lang');
const langBtn = document.getElementById('lang-switch-btn');
if (langBtn && wrapNavLang) {
  langBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    wrapNavLang.classList.toggle('is-open');
    if (wrapNavCommunity) wrapNavCommunity.classList.remove('is-open');
  });
}

// Close all popups when clicking outside
window.addEventListener('click', () => {
  document.querySelectorAll('.nav-dropdown-wrap').forEach((wrap) => {
    wrap.classList.remove('is-open');
  });
});


// ==========================================================================
// Experience Dock Manual Toggle (X Button & Sky Camera Sync)
// ==========================================================================

const experienceDock = document.getElementById('experience-dock') || document.querySelector('.experience-dock');
const btnCloseDock = document.getElementById('btn-close-dock');
const btnDockToggle = document.getElementById('btn-dock-toggle');
const blockExperience = document.getElementById('block-experience');
const skyHint = document.querySelector('.experience-sky-hint');

function showDock() {
  isDockHidden = false;
  if (experienceDock) {
    experienceDock.classList.remove('dock-hidden');
  }
  if (btnDockToggle) {
    btnDockToggle.classList.remove('visible');
  }
  updateExperienceCamera();
}

function hideDock() {
  isDockHidden = true;
  if (experienceDock) {
    experienceDock.classList.add('dock-hidden');
  }
  if (btnDockToggle) {
    btnDockToggle.classList.add('visible');
  }
  updateExperienceCamera();
}

if (btnCloseDock) {
  btnCloseDock.addEventListener('click', (e) => {
    e.stopPropagation();
    hideDock();
  });
}

if (btnDockToggle) {
  btnDockToggle.addEventListener('click', (e) => {
    e.stopPropagation();
    showDock();
  });
}


// ==========================================================================
// 6. Main 60 FPS Render Loop
// ==========================================================================

function animate() {
  requestAnimationFrame(animate);

  clock.update();
  const deltaTime = clock.deltaTime;

  // Smooth camera transition to target view
  if (cameraManager && cameraManager.instance && currentCamTarget) {
    cameraManager.instance.position.lerp(currentCamTarget.pos, 0.04);
    currentLookTarget.lerp(currentCamTarget.look, 0.04);
    cameraManager.instance.lookAt(currentLookTarget);
  }

  // Update physics and firework particles
  if (fireworkSystem && typeof fireworkSystem.update === 'function') {
    fireworkSystem.update(deltaTime);
  }
  if (cometSystem && typeof cometSystem.update === 'function') {
    cometSystem.update(deltaTime);
  }
  if (trailSystem && typeof trailSystem.update === 'function') {
    trailSystem.update(deltaTime);
  }
  if (skyLightReactionSystem && typeof skyLightReactionSystem.update === 'function') {
    skyLightReactionSystem.update(deltaTime);
  }
  if (smokeSystem && typeof smokeSystem.update === 'function') {
    smokeSystem.update(deltaTime);
  }

  // Update Sequencer and Show Director
  if (fireworkSequencer && typeof fireworkSequencer.update === 'function') {
    fireworkSequencer.update(deltaTime);
  }
  if (showDirector && typeof showDirector.update === 'function') {
    showDirector.update(deltaTime);

    // Continuous YouTube drift compensation
    if (showDirector.isPlaying && currentPlaybackMode === 'youtube' && !youtubeSyncManager.isSeeking) {
      const now = performance.now();
      if (now - lastYtSyncTime > 500) {
        lastYtSyncTime = now;
        const ytShowTime = youtubeSyncManager.getShowTime();
        if (youtubeSyncManager.isPlaying && ytShowTime > 0) {
          const drift = Math.abs(showDirector.elapsedTime - ytShowTime);
          if (drift > 0.4) {
            showDirector.seek(ytShowTime);
          }
        }
      }
    }

    // Update timer display and timeline scrubber
    if (showDirector.isPlaying) {
      if (showTimeDisplay) {
        showTimeDisplay.textContent = `${formatTime(showDirector.elapsedTime)} / ${formatTime(showDurationTotal)}`;
      }
      updateScrubberUI(showDirector.elapsedTime, showDurationTotal);

      if (showDurationTotal > 0 && showDirector.elapsedTime >= showDurationTotal + 2) {
        stopCurrentShow();
        if (stageStatusText) stageStatusText.textContent = t('status_completed', currentLang);
      }
    }
  }

  // Render scene
  if (postProcessing) {
    postProcessing.render();
  } else if (renderer && sceneManager && cameraManager) {
    renderer.render(sceneManager.instance, cameraManager.instance);
  }
}

// Start animation loop
animate();

// Smoothly Dismiss Page Preloader Screen
function hidePreloader() {
  const loader = document.getElementById('app-loader');
  if (loader) {
    const progressFill = loader.querySelector('.loader-progress-fill');
    if (progressFill) {
      progressFill.style.animation = 'none';
      progressFill.style.width = '100%';
    }

    const statusText = loader.querySelector('.loader-status');
    if (statusText) {
      statusText.textContent = 'Systems Ready!';
      statusText.style.color = '#00e5ff';
      statusText.style.textShadow = '0 0 10px rgba(0, 229, 255, 0.6)';
    }

    setTimeout(() => {
      loader.classList.add('fade-out');
      setTimeout(() => {
        if (loader && loader.parentNode) {
          loader.remove();
        }
      }, 650);
    }, 400);
  }
}

if (document.readyState === 'complete') {
  hidePreloader();
} else {
  window.addEventListener('load', hidePreloader);
  setTimeout(hidePreloader, 3500);
}

// ==========================================================================
// Dynamic Site Config Hydration (editable via Admin App)
// ==========================================================================
function isSafeHttpUrl(value) {
  if (!value || typeof value !== 'string') return false;
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

function applySiteConfig(config) {
  if (!config || typeof config !== 'object') return;

  const introUrl = config?.media?.introVideoUrl;
  if (introUrl && isSafeHttpUrl(introUrl)) {
    const iframe = document.querySelector('[data-site-config="media.introVideoUrl"]');
    if (iframe && iframe.getAttribute('src') !== introUrl) {
      iframe.setAttribute('src', introUrl);
    }
  }

  const downloadUrl = config?.downloads?.windowsUrl;
  if (downloadUrl && isSafeHttpUrl(downloadUrl)) {
    document.querySelectorAll('[data-site-config="downloads.windowsUrl"]').forEach((el) => {
      el.setAttribute('href', downloadUrl);
    });
  }

  const social = config?.social || {};
  ['tiktok', 'youtube', 'facebook', 'github'].forEach((channel) => {
    const entry = social[channel];
    if (!entry) return;
    const enabled = entry.enabled !== false;
    const url = typeof entry.url === 'string' ? entry.url.trim() : '';
    document.querySelectorAll(`[data-site-config="social.${channel}"]`).forEach((el) => {
      if (!enabled) {
        el.style.display = 'none';
        return;
      }
      el.style.display = '';
      if (url && isSafeHttpUrl(url)) {
        el.setAttribute('href', url);
      }
    });
  });
}

async function hydrateSiteConfig() {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 3000);
  try {
    const res = await fetch('/api/site-config', {
      signal: controller.signal
    });
    if (!res.ok) return;
    const config = await res.json();
    applySiteConfig(config);
  } catch {
    // Keep static HTML defaults silently if offline or unconfigured
  } finally {
    clearTimeout(timer);
  }
}

hydrateSiteConfig();

// ==========================================================================
// Software Features Carousel Controller (Auto-play 4 images)
// ==========================================================================
function initFeaturesCarousel() {
  const slides = Array.from(document.querySelectorAll('.carousel-slide'));
  const dots = Array.from(document.querySelectorAll('.carousel-dot'));
  const featureItems = Array.from(document.querySelectorAll('.feature-item'));
  const btnPrev = document.getElementById('btn-carousel-prev');
  const btnNext = document.getElementById('btn-carousel-next');
  const viewport = document.getElementById('features-carousel-viewport');

  if (slides.length === 0) return;

  let activeIndex = 0;
  let autoPlayTimer = null;
  const AUTO_PLAY_INTERVAL = 3800; // 3.8 seconds per slide

  function goToSlide(index) {
    activeIndex = (index + slides.length) % slides.length;

    slides.forEach((slide, i) => {
      slide.classList.toggle('active', i === activeIndex);
    });

    dots.forEach((dot, i) => {
      dot.classList.toggle('active', i === activeIndex);
    });

    featureItems.forEach((item, i) => {
      item.classList.toggle('active', i === activeIndex);
    });
  }

  function startAutoPlay() {
    stopAutoPlay();
    autoPlayTimer = setInterval(() => {
      goToSlide(activeIndex + 1);
    }, AUTO_PLAY_INTERVAL);
  }

  function stopAutoPlay() {
    if (autoPlayTimer) {
      clearInterval(autoPlayTimer);
      autoPlayTimer = null;
    }
  }

  if (btnPrev) {
    btnPrev.addEventListener('click', (e) => {
      e.stopPropagation();
      goToSlide(activeIndex - 1);
      startAutoPlay();
    });
  }

  if (btnNext) {
    btnNext.addEventListener('click', (e) => {
      e.stopPropagation();
      goToSlide(activeIndex + 1);
      startAutoPlay();
    });
  }

  dots.forEach((dot, i) => {
    dot.addEventListener('click', (e) => {
      e.stopPropagation();
      goToSlide(i);
      startAutoPlay();
    });
  });

  featureItems.forEach((item, i) => {
    item.addEventListener('click', () => {
      goToSlide(i);
      startAutoPlay();
    });
  });

  if (viewport) {
    viewport.addEventListener('mouseenter', stopAutoPlay);
    viewport.addEventListener('mouseleave', startAutoPlay);
    viewport.addEventListener('touchstart', stopAutoPlay, { passive: true });
    viewport.addEventListener('touchend', startAutoPlay, { passive: true });
  }

  startAutoPlay();
}

initFeaturesCarousel();
