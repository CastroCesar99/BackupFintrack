<<<<<<< HEAD
export type HapticType = 'light' | 'medium' | 'heavy' | 'success';

export async function triggerHaptic(type: HapticType): Promise<void> {
  // Haptics not supported on web - no-op function
  return;
}
=======
export type HapticType = 'light' | 'medium' | 'heavy' | 'success';

export async function triggerHaptic(type: HapticType): Promise<void> {
  // Haptics not supported on web - no-op function
  return;
}
>>>>>>> a7b8bddc07d439b465519a30364ec2c765c50199
