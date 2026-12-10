export function calculateAvatarCrop(imageWidth, imageHeight, viewportSize, zoom = 1, offsetX = 0, offsetY = 0) {
    if (![imageWidth, imageHeight, viewportSize, zoom, offsetX, offsetY].every(Number.isFinite) ||
        imageWidth <= 0 || imageHeight <= 0 || viewportSize <= 0 || zoom < 1) {
        throw new RangeError('Avatar crop dimensions and zoom must be positive finite numbers.');
    }

    const scale = Math.max(viewportSize / imageWidth, viewportSize / imageHeight) * zoom;
    const width = imageWidth * scale;
    const height = imageHeight * scale;
    const centeredLeft = (viewportSize - width) / 2;
    const centeredTop = (viewportSize - height) / 2;
    const left = Math.min(0, Math.max(viewportSize - width, centeredLeft + offsetX));
    const top = Math.min(0, Math.max(viewportSize - height, centeredTop + offsetY));

    return { scale, width, height, left, top };
}
