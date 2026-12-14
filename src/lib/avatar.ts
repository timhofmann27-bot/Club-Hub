/**
 * Generates a color based on a string (like a name or username)
 * Used for avatar backgrounds when no image is provided
 */
export function getAvatarColor(str: string): string {
  let hash = 0;
  for (let i = 0; i < str.length; i++) {
    hash = str.charCodeAt(i) + ((hash << 5) - hash);
  }
  
  // Keep fallback avatars inside the Ember system instead of generating
  // arbitrary rainbow hues. The selection remains deterministic per name.
  const emberAvatarPalette = [
    '#7b604d', // warm umber
    '#6e675d', // warm slate
    '#7a7052', // muted ochre
    '#6a7264', // grey sage
    '#6d7859', // olive sage (abgedunkelt: Weiß ≥ 4,5:1)
    '#725c4f', // dark terracotta
  ];

  return emberAvatarPalette[Math.abs(hash) % emberAvatarPalette.length];
}

/**
 * Gets initials from a name
 */
export function getInitials(name: string | null | undefined): string {
  return (name || "U")
    .split(' ')
    .map(part => part[0])
    .join('')
    .toUpperCase()
    .slice(0, 2);
}

/**
 * Handles avatar file validation and processing
 */
export function processAvatarFile(file: File): Promise<string | null> {
  return new Promise((resolve) => {
    // Validate file type
    if (!file.type.match('image.*')) {
      resolve(null);
      return;
    }
    
    // Validate file size (max 500KB)
    if (file.size > 500 * 1024) {
      resolve(null);
      return;
    }
    
    const reader = new FileReader();
    reader.onload = () => {
      resolve(reader.result as string);
    };
    reader.onerror = () => {
      resolve(null);
    };
    reader.readAsDataURL(file);
  });
}
