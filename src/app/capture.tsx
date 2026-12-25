import React from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import * as DocumentPicker from 'expo-document-picker';
import * as ImagePicker from 'expo-image-picker';
import { useTheme } from '@/hooks/useTheme';
import { useAppStore } from '@/store/useAppStore';
import { parseDocumentText } from '@/extraction/parser';
import { RADIUS, SPACING } from '@/constants/theme';

const SAMPLE_INVOICE_TEXT = `TAX INVOICE
Infiniti Retail Ltd - Croma
GSTIN: 29AABCI1234F1Z5
Invoice Number: CRM-2026-88412
Invoice Date: 15/06/2026
LG 1.5T Dual Inverter AC 1 42,990.00
V-Guard Stabilizer VG-400 1 3,200.00
Warranty: 1 year comprehensive warranty, 5 years PCB warranty, 10 years compressor warranty
Grand Total: ₹46,190.00`;

export default function CaptureScreen() {
  const theme = useTheme();
  const currency = useAppStore((s) => s.currency);
  const dateFormat = useAppStore((s) => s.dateFormat);
  const setPendingCapture = useAppStore((s) => s.setPendingCapture);
  const [pastedText, setPastedText] = React.useState('');

  const openVerify = (sourceUri: string, mimeType: string, originalName: string, text: string) => {
    const extraction = parseDocumentText(text, {
      engine: sourceUri === 'sample://invoice' ? 'pdf_text' : 'manual',
      defaultCurrency: currency,
      dateFormatPref: dateFormat,
    });
    setPendingCapture({
      sourceUri,
      mimeType,
      originalName,
      sourceHashSha256: `pending-${Date.now()}`,
      wasPwdLocked: false,
      extraction,
    });
    router.replace('/verify');
  };

  const handleCamera = async () => {
    const perm = await ImagePicker.requestCameraPermissionsAsync();
    if (!perm.granted) return;
    const res = await ImagePicker.launchCameraAsync({ quality: 0.85, allowsEditing: true });
    if (!res.canceled && res.assets[0]) {
      const a = res.assets[0];
      openVerify(a.uri, a.mimeType ?? 'image/jpeg', a.fileName ?? 'scan.jpg', '');
    }
  };

  const handlePickPdf = async () => {
    const res = await DocumentPicker.getDocumentAsync({
      type: ['application/pdf', 'image/*'],
      copyToCacheDirectory: true,
    });
    if (!res.canceled && res.assets[0]) {
      const a = res.assets[0];
      openVerify(a.uri, a.mimeType ?? 'application/pdf', a.name, '');
    }
  };

  const handleGallery = async () => {
    const res = await ImagePicker.launchImageLibraryAsync({ quality: 0.9 });
    if (!res.canceled && res.assets[0]) {
      const a = res.assets[0];
      openVerify(a.uri, a.mimeType ?? 'image/jpeg', a.fileName ?? 'photo.jpg', '');
    }
  };

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: theme.bg }]}>
      <View style={styles.header}>
        <Text style={[styles.title, { color: theme.text }]}>Add to Keepora Vault</Text>
        <Pressable onPress={() => router.back()} hitSlop={10}>
          <Ionicons name="close" size={24} color={theme.text} />
        </Pressable>
      </View>

      <ScrollView contentContainerStyle={styles.content}>
        <Text style={[styles.sub, { color: theme.textMuted }]}>
          100% offline processing. Direct PDF text extraction runs first before Apple Vision / Google ML Kit OCR.
        </Text>

        <View style={styles.grid}>
          <ActionTile
            icon="camera-outline"
            title="Scan Document"
            subtitle="Camera capture"
            primary
            theme={theme}
            onPress={() => void handleCamera()}
          />
          <ActionTile
            icon="document-lock-outline"
            title="Import PDF"
            subtitle="Unlock & extract"
            theme={theme}
            onPress={() => void handlePickPdf()}
          />
          <ActionTile
            icon="images-outline"
            title="Import Photo"
            subtitle="JPG / PNG / HEIC"
            theme={theme}
            onPress={() => void handleGallery()}
          />
          <ActionTile
            icon="flask-outline"
            title="Try Sample Bill"
            subtitle="AC + Stabilizer GST"
            theme={theme}
            onPress={() => openVerify('sample://invoice', 'application/pdf', 'Croma_AC_Invoice.pdf', SAMPLE_INVOICE_TEXT)}
          />
        </View>

        <View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
          <Text style={[styles.cardTitle, { color: theme.text }]}>Paste Bill / Policy Text (Dev Test)</Text>
          <TextInput
            multiline
            numberOfLines={4}
            value={pastedText}
            onChangeText={setPastedText}
            placeholder="Paste invoice or insurance text to test offline regex & template extraction…"
            placeholderTextColor={theme.textMuted}
            style={[styles.textarea, { backgroundColor: theme.surface, borderColor: theme.border, color: theme.text }]}
          />
          <Pressable
            onPress={() => openVerify('paste://manual', 'text/plain', 'Pasted_Record.txt', pastedText)}
            style={[styles.btn, { backgroundColor: theme.primary, opacity: pastedText.trim() ? 1 : 0.5 }]}
            disabled={!pastedText.trim()}
          >
            <Text style={[styles.btnText, { color: theme.primaryText }]}>Extract Fields Locally</Text>
          </Pressable>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

function ActionTile({
  icon,
  title,
  subtitle,
  primary,
  theme,
  onPress,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  title: string;
  subtitle: string;
  primary?: boolean;
  theme: ReturnType<typeof useTheme>;
  onPress: () => void;
}) {
  return (
    <Pressable
      onPress={onPress}
      style={[
        styles.tile,
        {
          backgroundColor: primary ? theme.primary : theme.card,
          borderColor: primary ? theme.primary : theme.border,
        },
      ]}
    >
      <Ionicons name={icon} size={26} color={primary ? theme.primaryText : theme.primary} />
      <Text style={[styles.tileTitle, { color: primary ? theme.primaryText : theme.text }]}>{title}</Text>
      <Text style={[styles.tileSub, { color: primary ? theme.primaryText : theme.textMuted, opacity: primary ? 0.85 : 1 }]}>
        {subtitle}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', padding: SPACING.lg, paddingBottom: SPACING.sm },
  title: { fontSize: 20, fontWeight: '800' },
  content: { padding: SPACING.lg, gap: SPACING.lg },
  sub: { fontSize: 13, lineHeight: 19 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACING.sm },
  tile: { width: '48.6%', padding: SPACING.lg, borderRadius: RADIUS.lg, borderWidth: 1, gap: 6 },
  tileTitle: { fontSize: 14, fontWeight: '700' },
  tileSub: { fontSize: 12 },
  card: { padding: SPACING.md, borderRadius: RADIUS.lg, borderWidth: 1, gap: SPACING.sm },
  cardTitle: { fontSize: 14, fontWeight: '700' },
  textarea: { borderRadius: RADIUS.md, borderWidth: 1, padding: SPACING.md, minHeight: 92, fontSize: 13, textAlignVertical: 'top' },
  btn: { paddingVertical: 12, borderRadius: RADIUS.md, alignItems: 'center' },
  btnText: { fontSize: 14, fontWeight: '700' },
});
