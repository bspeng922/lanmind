/**
 * trayAvatar.ts — Converts a user avatar string or URL into a 32x32 RGBA array for the native tray icon.
 */
export const avatarToTrayRgba = async (avatar: string | undefined, fallback: string): Promise<number[]> => {
  const canvas = document.createElement('canvas');
  canvas.width = 32;
  canvas.height = 32;
  const context = canvas.getContext('2d');
  if (!context) return [];
  context.clearRect(0, 0, 32, 32);
  context.fillStyle = '#2563eb';
  context.fillRect(0, 0, 32, 32);
  if (avatar && (avatar.startsWith('data:image') || avatar.startsWith('http'))) {
    try {
      const image = new Image();
      image.crossOrigin = 'anonymous';
      image.src = avatar;
      await new Promise<void>((resolve, reject) => {
        image.onload = () => resolve();
        image.onerror = () => reject(new Error('avatar image failed'));
      });
      context.drawImage(image, 0, 0, 32, 32);
    } catch {
      context.fillStyle = '#2563eb';
      context.fillRect(0, 0, 32, 32);
    }
  } else {
    context.fillStyle = '#2563eb';
    context.fillRect(0, 0, 32, 32);
    context.fillStyle = '#ffffff';
    context.font = '20px "Segoe UI Emoji", sans-serif';
    context.textAlign = 'center';
    context.textBaseline = 'middle';
    context.fillText(avatar || fallback || '•', 16, 16);
  }
  try {
    return Array.from(context.getImageData(0, 0, 32, 32).data);
  } catch {
    return [];
  }
};
