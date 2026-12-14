// Build the four tone curves once. Each row is [intensity, RGB].
var renderStyle = (() => {
  const curves = [
    [[0,0x000000],[32,0x161616],[96,0x606060],[160,0xacacac],[224,0xededed],[255,0xffffff]],
    [[0,0x080414],[27,0x211038],[58,0x739614],[96,0xb4f50b],[151,0xecff8b],[220,0xfff9df],[255,0xffffff]],
    [[0,0x180014],[27,0x410525],[96,0xff227d],[151,0xff938b],[220,0xffe4c8],[255,0xffffff]],
    [[0,0x01051b],[27,0x071449],[96,0x154efb],[151,0x56baff],[220,0xd9f5ff],[255,0xffffff]]
  ].map(stops => {
    const lut = new Uint8ClampedArray(256 * 3);
    for (let n = 1; n < stops.length; n++) {
      const [lo, a] = stops[n - 1], [hi, b] = stops[n];
      for (let i = lo; i <= hi; i++) {
        const t = (i - lo) / (hi - lo);
        for (let c = 0; c < 3; c++) {
          const shift = 16 - c * 8;
          lut[i * 3 + c] = ((a >> shift) & 255) * (1 - t) + ((b >> shift) & 255) * t;
        }
      }
    }
    return lut;
  });
  return function renderStyle(ctx, mode = 0) {
    const lut = curves[mode - 1];
    if (!lut || !ctx.canvas.width || !ctx.canvas.height) return;
    const image = ctx.getImageData(0, 0, ctx.canvas.width, ctx.canvas.height);
    const data = image.data;
    for (let i = 0; i < data.length; i += 4) {
      // Blue weighting keeps violet details distinct against orange.
      const index = ((51 * data[i] + 150 * data[i + 1] + 55 * data[i + 2] + 128) >> 8) * 3;
      data[i] = lut[index];
      data[i + 1] = lut[index + 1];
      data[i + 2] = lut[index + 2];
    }
    ctx.putImageData(image, 0, 0);
  };
})();
