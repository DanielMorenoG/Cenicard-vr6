import * as ImageManipulator from 'expo-image-manipulator';
import { supabase } from './supabase';

const FOTO_WIDTH  = 600;
const FOTO_HEIGHT = 800;

/**
 * Redimensiona la imagen, la convierte a JPEG con fondo blanco
 * y la sube usando base64 — funciona 100% en Expo Go sin dependencias extra.
 */
export const uploadFoto = async (uri: string, userId: string): Promise<string | null> => {
  try {
    // 1. Procesar imagen: resize + JPEG (aplana transparencia → fondo blanco)
    const procesada = await ImageManipulator.manipulateAsync(
      uri,
      [{ resize: { width: FOTO_WIDTH, height: FOTO_HEIGHT } }],
      {
        compress: 0.88,
        format:   ImageManipulator.SaveFormat.JPEG,
        base64:   true,   // pedimos base64 directamente
      }
    );

    if (!procesada.base64) {
      console.error('uploadFoto: no se obtuvo base64');
      return null;
    }

    const path = `${userId}/perfil.jpg`;

    // 2. Convertir base64 a ArrayBuffer (sin fetch, sin blob, sin FileSystem)
    const byteCharacters = atob(procesada.base64);
    const byteArray = new Uint8Array(byteCharacters.length);
    for (let i = 0; i < byteCharacters.length; i++) {
      byteArray[i] = byteCharacters.charCodeAt(i);
    }

    // 3. Subir el ArrayBuffer — esto sí funciona en Expo Go
    const { error } = await supabase.storage
      .from('fotos-perfil')
      .upload(path, byteArray.buffer, {
        contentType: 'image/jpeg',
        upsert:      true,
      });

    if (error) {
      console.error('uploadFoto storage error:', error.message);
      return null;
    }

    // 4. URL pública con cache-buster para forzar recarga
    const { data } = supabase.storage.from('fotos-perfil').getPublicUrl(path);
    return data.publicUrl ? `${data.publicUrl}?t=${Date.now()}` : null;

  } catch (e) {
    console.error('uploadFoto excepción:', e);
    return null;
  }
};