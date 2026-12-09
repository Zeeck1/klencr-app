/**
 * Metro can fail resolving `expo-document-picker` main entry (`export * from './types'`).
 * This shim imports only the native module so the bundler never loads `build/index.js`.
 */
import ExpoDocumentPicker from 'expo-document-picker/build/ExpoDocumentPicker';

export type DocumentPickerAsset = {
  name: string;
  size?: number;
  uri: string;
  mimeType?: string;
  lastModified?: number;
};

export type DocumentPickerResult =
  | { canceled: true; assets: null }
  | { canceled: false; assets: DocumentPickerAsset[] };

export async function getDocumentAsync({
  type = '*/*',
  copyToCacheDirectory = true,
  multiple = false,
  base64 = true,
}: {
  type?: string | string[];
  copyToCacheDirectory?: boolean;
  multiple?: boolean;
  base64?: boolean;
} = {}): Promise<DocumentPickerResult> {
  const mimeTypes = typeof type === 'string' ? [type] : type;
  return await ExpoDocumentPicker.getDocumentAsync({
    type: mimeTypes,
    copyToCacheDirectory,
    multiple,
    base64,
  });
}
