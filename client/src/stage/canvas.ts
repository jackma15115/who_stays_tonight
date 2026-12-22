/**
 * For every picture that is drawn once and then used as a texture: kept in ordinary memory. A canvas is kept on the
 * graphics card otherwise, and when a phone takes that away from a page in the background, or the driver starts again,
 * the picture is gone and the texture comes back blank for the rest of the match.
 */
export const KEPT: CanvasRenderingContext2DSettings = { willReadFrequently: true };
