export const renderingConfig = {
  renderer: {
    antialias: true,
    exposure: 0.98,
    maxPixelRatio: 2
  },
  post: {
    enabled: true,
    bloom: {
      enabled: true,
      strength: 0.18,
      radius: 0.60,
      threshold: 1.12
    },
    aa: {
      enabled: false,
      mode: 'fxaa'
    }
  }
};
