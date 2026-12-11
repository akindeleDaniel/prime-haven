// Public delivery only. Never use transformed URLs for provider inspection or cleanup.
export function cloudinaryDelivery(url: string, width: number): string {
  if (!Number.isInteger(width) || width < 1 || width > 2400) throw new Error("Invalid image width.");
  const match = /^(https:\/\/res\.cloudinary\.com\/[a-z0-9_-]+\/image\/upload\/)(v\d+\/[a-z0-9_/-]+\.(?:jpg|png|webp))$/i.exec(url);
  return match ? `${match[1]}c_limit,w_${width},q_auto,f_auto/${match[2]}` : url;
}
export function cloudinarySrcSet(url: string, widths: readonly number[]): string {
  return widths.map(width => `${cloudinaryDelivery(url, width)} ${width}w`).join(", ");
}
