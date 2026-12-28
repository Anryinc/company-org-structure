type PhotoResolver = (photoId: string) => string;

let resolver: PhotoResolver = (photoId) => `/api/photos/${photoId}`;

export function setPhotoResolver(next: PhotoResolver): void {
  resolver = next;
}

export function photoSrc(photoId: string): string {
  return resolver(photoId);
}
