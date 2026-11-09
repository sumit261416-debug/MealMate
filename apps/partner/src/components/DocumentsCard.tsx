import Ionicons from '@expo/vector-icons/Ionicons';
import * as DocumentPicker from 'expo-document-picker';
import * as ImagePicker from 'expo-image-picker';
import { useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { Card, colors, radius, useSheet } from '@mealmate/ui';

import type { DocumentType, PartnerDocument } from '@/lib/api';
import { useSession } from '@/lib/session';

const LABEL: Record<DocumentType, string> = {
  fssai: 'FSSAI certificate',
  id_proof: 'Owner ID proof',
};

type PickedFile = { uri: string; name: string; type: string };

/** Verification documents; removable until the kitchen is approved. */
export function DocumentsCard({
  documents,
  locked,
  onChanged,
}: {
  documents: PartnerDocument[];
  locked: boolean;
  onChanged: () => Promise<unknown>;
}) {
  const { request } = useSession();
  const alert = useSheet();
  const [busy, setBusy] = useState<DocumentType>();

  async function upload(docType: DocumentType, file: PickedFile) {
    const form = new FormData();
    form.append('docType', docType);
    // React Native's FormData sends a { uri, name, type } descriptor as a file part.
    form.append('file', file as unknown as Blob);
    setBusy(docType);
    try {
      await request('/documents', { method: 'POST', body: form });
    } catch (e) {
      alert('Upload failed', (e as Error).message);
    } finally {
      await onChanged();
      setBusy(undefined);
    }
  }

  async function pickPhoto(docType: DocumentType) {
    const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.7 });
    if (result.canceled) return;
    const [asset] = result.assets;
    await upload(docType, { uri: asset.uri, name: asset.fileName ?? 'photo.jpg', type: asset.mimeType ?? 'image/jpeg' });
  }

  async function pickFile(docType: DocumentType) {
    const result = await DocumentPicker.getDocumentAsync({
      type: ['application/pdf', 'image/jpeg', 'image/png'],
      copyToCacheDirectory: true,
    });
    if (result.canceled) return;
    const [asset] = result.assets;
    await upload(docType, { uri: asset.uri, name: asset.name, type: asset.mimeType ?? 'application/pdf' });
  }

  function choose(docType: DocumentType) {
    alert(`Upload ${LABEL[docType]}`, 'PDF, JPG or PNG, up to 5 MB.', [
      { text: 'Photo library', onPress: () => void pickPhoto(docType) },
      { text: 'PDF or file', onPress: () => void pickFile(docType) },
      { text: 'Cancel', style: 'cancel' },
    ]);
  }

  function remove(doc: PartnerDocument) {
    alert('Remove document?', doc.originalName ?? LABEL[doc.docType], [
      {
        text: 'Remove',
        style: 'destructive',
        onPress: async () => {
          try {
            await request(`/documents/${doc.id}`, { method: 'DELETE' });
          } catch (e) {
            alert('Could not remove document', (e as Error).message);
          }
          await onChanged();
        },
      },
      { text: 'Cancel', style: 'cancel' },
    ]);
  }

  return (
    <Card>
      <View style={styles.titleRow}>
        <View style={styles.icon}>
          <Ionicons name="document-text" size={16} color={colors.brand} />
        </View>
        <Text style={styles.title}>Documents</Text>
      </View>
      {(Object.keys(LABEL) as DocumentType[]).map((docType) => {
        const uploaded = documents.filter((doc) => doc.docType === docType);
        return (
          <View key={docType} style={styles.group}>
            <View style={styles.row}>
              <Ionicons
                name={uploaded.length ? 'checkmark-circle' : 'ellipse-outline'}
                size={20}
                color={uploaded.length ? colors.brand : colors.muted}
              />
              <Text style={styles.label}>{LABEL[docType]}</Text>
              <Pressable
                hitSlop={8}
                style={styles.upload}
                disabled={busy !== undefined}
                onPress={() => choose(docType)}
              >
                {busy === docType ? (
                  <ActivityIndicator color={colors.brand} />
                ) : (
                  <Text style={styles.uploadText}>{uploaded.length ? 'Add' : 'Upload'}</Text>
                )}
              </Pressable>
            </View>
            {uploaded.map((doc) => (
              <View key={doc.id} style={styles.file}>
                <Ionicons name="attach" size={16} color={colors.muted} />
                <Text style={styles.fileName} numberOfLines={1}>
                  {doc.originalName ?? 'document'}
                </Text>
                {!locked && (
                  <Pressable hitSlop={8} onPress={() => remove(doc)}>
                    <Ionicons name="trash-outline" size={18} color={colors.muted} />
                  </Pressable>
                )}
              </View>
            ))}
          </View>
        );
      })}
    </Card>
  );
}

const styles = StyleSheet.create({
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  icon: {
    width: 28,
    height: 28,
    borderRadius: radius.sm,
    backgroundColor: colors.brandSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: { fontSize: 17, fontWeight: '800', color: colors.text },
  group: { gap: 6 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  label: { flex: 1, fontSize: 15, fontWeight: '700', color: colors.text },
  upload: {
    minWidth: 72,
    alignItems: 'center',
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: radius.pill,
    backgroundColor: colors.brandSoft,
  },
  uploadText: { fontSize: 13, fontWeight: '800', color: colors.brand },
  file: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginLeft: 30,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: radius.sm,
    backgroundColor: colors.bg,
  },
  fileName: { flex: 1, fontSize: 13, color: colors.muted },
});
