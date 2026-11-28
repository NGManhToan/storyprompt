/**
 * Tên file khi tải ảnh Flow: theo số cảnh. Cảnh 1 → "1.png", cảnh 2 → "2.png".
 * Mỗi cảnh một ảnh, không có hậu tố (người dùng không chia shot). Nếu lỡ có nhiều ảnh, file zip
 * chỉ lấy ảnh mới nhất của cảnh. Giữ đuôi thật của ảnh (.png/.jpg/.webp). Không thêm số 0 ở đầu.
 */
export type FlowNameScene = { sceneId: string; images: { file: string; createdAt?: number }[] };

/** "001" → "1", "001-s2" (shot) → "1", "12a" → "12". Không có số thì dùng tên cảnh đã làm sạch. */
export function sceneNumber(sceneId: string): string {
  const match = /^0*(\d+)/.exec(sceneId.trim());
  if (match) return match[1] || "0";
  return sceneId.replace(/[^\p{L}\p{N}_-]+/gu, "-").replace(/^-+|-+$/g, "") || "canh";
}

function extOf(file: string): string {
  const match = /\.([a-z0-9]{2,5})$/i.exec(file);
  return match ? `.${match[1].toLowerCase()}` : ".png";
}

/** Bảng file gốc → tên tải về: mọi ảnh của cảnh N đều tên "N.<đuôi>". */
export function flowDownloadNames(scenes: FlowNameScene[]): Map<string, string> {
  const names = new Map<string, string>();
  for (const scene of scenes) {
    const key = sceneNumber(scene.sceneId);
    for (const image of scene.images) names.set(image.file, `${key}${extOf(image.file)}`);
  }
  return names;
}

/** Ảnh đưa vào zip: một ảnh mỗi cảnh (ảnh mới nhất), theo thứ tự cảnh. */
export function flowZipPicks<T extends { file: string; createdAt?: number }>(scenes: { sceneId: string; images: T[] }[]): { name: string; image: T }[] {
  const picks = new Map<string, T>();
  for (const scene of scenes) {
    const key = sceneNumber(scene.sceneId);
    for (const image of scene.images) {
      const prev = picks.get(key);
      if (!prev || (image.createdAt ?? 0) >= (prev.createdAt ?? 0)) picks.set(key, image);
    }
  }
  return [...picks.entries()].map(([key, image]) => ({ name: `${key}${extOf(image.file)}`, image }));
}

export function flowDownloadName(scenes: FlowNameScene[], file: string): string {
  return flowDownloadNames(scenes).get(file) ?? file;
}
