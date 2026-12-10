// How far the landing scene's view has turned and shaken (FoldScene.tsx), in
// css px: the painting moves right by `x` and down by `y`. The sky behind the
// page (LiquidSky.tsx) reads it every frame so it moves with the view, like
// one camera turning, instead of the airport sliding across a still sky.
export const viewShift = { x: 0, y: 0 };
