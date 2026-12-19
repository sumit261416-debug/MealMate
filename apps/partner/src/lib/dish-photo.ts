import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';

import type { MenuItem } from './api';
import { filePart, type PhoneFile } from './upload';

/** A photo ready to upload. */
export type DishPhoto = PhoneFile;

// Sharp on any phone screen, and about 200 KB, so it uploads quickly on mobile data.
const SIZE = 1080;

/**
 * Lets the cook choose a photo from their phone, cropped square (the apps show dishes in squares), then
 * shrinks it and saves it as a new JPEG. Saving it again also drops the photo's place and camera details.
 * null: they cancelled.
 */
export async function pickDishPhoto(): Promise<DishPhoto | null> {
  const result = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: ['images'],
    allowsEditing: true,
    aspect: [1, 1],
    quality: 1,
  });
  if (result.canceled) return null;
  const [asset] = result.assets;

  const context = ImageManipulator.manipulate(asset.uri);
  if (Math.max(asset.width, asset.height) > SIZE) {
    context.resize(asset.width >= asset.height ? { width: SIZE } : { height: SIZE });
  }
  const image = await context.renderAsync();
  try {
    const saved = await image.saveAsync({ compress: 0.8, format: SaveFormat.JPEG });
    return { uri: saved.uri, name: 'dish.jpg', type: 'image/jpeg' };
  } finally {
    image.release();
    context.release();
  }
}

type Request = <T>(path: string, init?: RequestInit) => Promise<T>;

/** Uploads a dish's photo, replacing the one before. */
export function uploadDishPhoto(request: Request, itemId: string, photo: DishPhoto) {
  const form = new FormData();
  form.append('photo', filePart(photo));
  return request<MenuItem>(`/menu/items/${itemId}/photo`, { method: 'PUT', body: form });
}

export function removeDishPhoto(request: Request, itemId: string) {
  return request<MenuItem>(`/menu/items/${itemId}/photo`, { method: 'DELETE' });
}

/** What the API's AI read from a dish photo. Suggestions only: nothing is saved. */
export type DishPhotoDetails = {
  name: string;
  description: string | null;
  isVeg: boolean | null;
  allergens: string | null;
  pricePaise: number | null;
};

export function readDishPhotoDetails(request: Request, photo: DishPhoto) {
  const form = new FormData();
  form.append('photo', filePart(photo));
  return request<DishPhotoDetails>('/menu/items/photo-details', { method: 'POST', body: form });
}

/** A dish read from a menu card photo, for the partner to check before adding it. */
export type MenuCardDish = {
  name: string;
  description: string | null;
  pricePaise: number | null;
  isVeg: boolean | null;
  section: string | null;
  alreadyOnMenu: boolean;
};

export class CameraBlockedError extends Error {
  constructor(
    message: string,
    /** Only the phone's settings can allow the camera now. */
    readonly needsSettings: boolean,
  ) {
    super(message);
  }
}

// Menu text must stay legible, so menu photos are kept larger than dish photos.
const MENU_SIZE = 1800;

/**
 * A photo of the kitchen's menu card, from the camera or the gallery, uncropped (cards are tall),
 * shrunk and saved as a new JPEG without its place and camera details. null: they cancelled.
 */
export async function pickMenuPhoto(source: 'camera' | 'library'): Promise<DishPhoto | null> {
  if (source === 'camera') {
    const permission = await ImagePicker.requestCameraPermissionsAsync();
    if (!permission.granted) {
      // Asked before and refused for good: only the phone's settings can allow it now.
      throw new CameraBlockedError(
        permission.canAskAgain
          ? 'MealMate needs the camera to photograph your menu. Tap "Take a photo" and allow it, or choose a photo from your gallery.'
          : 'Camera access is turned off for MealMate. Turn it on in Settings, or choose a photo from your gallery.',
        !permission.canAskAgain,
      );
    }
  }
  const options: ImagePicker.ImagePickerOptions = { mediaTypes: ['images'], quality: 1 };
  const result =
    source === 'camera' ? await ImagePicker.launchCameraAsync(options) : await ImagePicker.launchImageLibraryAsync(options);
  if (result.canceled) return null;
  const [asset] = result.assets;

  const context = ImageManipulator.manipulate(asset.uri);
  if (Math.max(asset.width, asset.height) > MENU_SIZE) {
    context.resize(asset.width >= asset.height ? { width: MENU_SIZE } : { height: MENU_SIZE });
  }
  const image = await context.renderAsync();
  try {
    const saved = await image.saveAsync({ compress: 0.85, format: SaveFormat.JPEG });
    return { uri: saved.uri, name: 'menu.jpg', type: 'image/jpeg' };
  } finally {
    image.release();
    context.release();
  }
}

export function readMenuCard(request: Request, photo: DishPhoto) {
  const form = new FormData();
  form.append('photo', filePart(photo));
  return request<{ dishes: MenuCardDish[] }>('/menu/items/menu-card', { method: 'POST', body: form });
}
