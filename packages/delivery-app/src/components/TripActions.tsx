import React, { useState } from 'react';
import { Image, Linking, Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import * as ImagePicker from 'expo-image-picker';
import { DELIVERY_FAILURE_LABELS, type DeliveryFailureReason, type Order } from '@obraya/shared';
import { api, apiError } from '@/lib/api';
import { quickPosition } from '@/lib/location';
import { colors, spacing } from '@/theme';
import { Button, ErrorText, styles as ui } from './ui';

// ADR-032: etapas del viaje y cierre de la entrega con el código del
// comprador (o foto de la cámara + quién lo recibió).

export const STAGE_LABELS: Record<string, string> = {
  assigned: 'Para retirar',
  picked_up: 'En camino',
  arriving: 'Llegando',
  failed: 'No entregado',
  returned: 'Devuelto al local',
};

type Photo = { uri: string; mimeType?: string };

async function takePhoto(): Promise<Photo | null> {
  const perm = await ImagePicker.requestCameraPermissionsAsync();
  if (!perm.granted) return null;
  const res = await ImagePicker.launchCameraAsync({ quality: 0.6, allowsEditing: false });
  if (res.canceled || !res.assets?.[0]) return null;
  return { uri: res.assets[0].uri, mimeType: res.assets[0].mimeType ?? 'image/jpeg' };
}

function photoPart(photo: Photo) {
  const ext = photo.mimeType === 'image/png' ? 'png' : 'jpg';
  // React Native arma el multipart con este objeto.
  return { uri: photo.uri, name: `foto.${ext}`, type: photo.mimeType ?? 'image/jpeg' } as unknown as Blob;
}

export function TripActions({ order }: { order: Order & Record<string, any> }) {
  const qc = useQueryClient();
  const [sheet, setSheet] = useState<'deliver' | 'fail' | null>(null);
  const refresh = () => {
    qc.invalidateQueries({ queryKey: ['mine'] });
    qc.invalidateQueries({ queryKey: ['available'] });
  };
  const step = useMutation({
    mutationFn: (action: 'picked-up' | 'arriving' | 'returned' | 'unassign') => api.put(`/delivery-orders/${order.id}/${action}`),
    onSuccess: refresh,
  });

  if (order.status === 'Entregado') {
    return <Text style={[ui.muted, { color: '#047857' }]}>Entregado {order.deliveryProof?.method === 'photo' ? 'con foto' : 'con código'}</Text>;
  }
  const stage = order.deliveryStage ?? 'assigned';

  return (
    <View style={{ gap: spacing.sm }}>
      {step.isError && <ErrorText>{apiError(step.error, 'No se pudo actualizar el pedido.')}</ErrorText>}

      {stage === 'assigned' && (
        <>
          <Button title="Retiré el pedido" onPress={() => step.mutate('picked-up')} loading={step.isPending} />
          <Button title="Soltar pedido (no lo voy a llevar)" tone="ghost" onPress={() => step.mutate('unassign')} disabled={step.isPending} />
        </>
      )}

      {(stage === 'picked_up' || stage === 'arriving') && (
        <>
          {order.buyerPhone ? (
            <Button
              title={`Llamar a ${order.buyerName?.split(' ')[0] ?? 'el comprador'}`}
              tone="neutral"
              onPress={() => Linking.openURL(`tel:${order.buyerPhone}`)}
            />
          ) : null}
          {stage === 'picked_up' && (
            <Button title="Estoy llegando (avisar al comprador)" tone="neutral" onPress={() => step.mutate('arriving')} loading={step.isPending} />
          )}
          <Button title="Entregar" tone="green" onPress={() => setSheet('deliver')} />
          <Button title="No pude entregarlo" tone="ghost" onPress={() => setSheet('fail')} />
        </>
      )}

      {stage === 'failed' && (
        <>
          <Text style={[ui.body, { color: colors.amber600 }]}>
            No entregado: {order.deliveryFailure ? DELIVERY_FAILURE_LABELS[order.deliveryFailure.reason as DeliveryFailureReason] : ''}.
            Devolvé la mercadería al local.
          </Text>
          <Button title="Lo devolví al local" onPress={() => step.mutate('returned')} loading={step.isPending} />
        </>
      )}

      {stage === 'returned' && <Text style={ui.muted}>Devuelto al local. No tenés que hacer nada más con este pedido.</Text>}

      <DeliverSheet visible={sheet === 'deliver'} order={order} onClose={() => setSheet(null)} onDone={refresh} />
      <FailSheet visible={sheet === 'fail'} order={order} onClose={() => setSheet(null)} onDone={refresh} />
    </View>
  );
}

function Sheet({ visible, title, onClose, children }: { visible: boolean; title: string; onClose: () => void; children: React.ReactNode }) {
  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose}>
        <Pressable style={styles.sheet} onPress={() => undefined}>
          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: spacing.md }}>
            <View style={styles.sheetHeader}>
              <Text style={styles.sheetTitle}>{title}</Text>
              <Pressable onPress={onClose} accessibilityLabel="Cerrar" hitSlop={12}>
                <Text style={styles.close}>✕</Text>
              </Pressable>
            </View>
            {children}
          </ScrollView>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

function DeliverSheet({ visible, order, onClose, onDone }: { visible: boolean; order: Order & Record<string, any>; onClose: () => void; onDone: () => void }) {
  const attemptsLeft = order.deliveryCodeAttemptsLeft ?? 5;
  const [mode, setMode] = useState<'code' | 'photo'>(attemptsLeft > 0 ? 'code' : 'photo');
  const [code, setCode] = useState('');
  const [note, setNote] = useState('');
  const [photo, setPhoto] = useState<Photo | null>(null);

  const deliver = useMutation({
    mutationFn: async () => {
      const pos = await quickPosition();
      if (mode === 'code') return api.put(`/delivery-orders/${order.id}/delivered`, { code, ...pos });
      const form = new FormData();
      form.append('photo', photoPart(photo as Photo));
      form.append('note', note);
      if (pos.lat != null) form.append('lat', String(pos.lat));
      if (pos.lng != null) form.append('lng', String(pos.lng));
      return api.post(`/delivery-orders/${order.id}/delivered-with-photo`, form, { headers: { 'Content-Type': 'multipart/form-data' } });
    },
    onSuccess: () => {
      onDone();
      onClose();
    },
    onError: (err) => {
      if (/foto/i.test(apiError(err, ''))) setMode('photo');
      onDone();
    },
  });

  return (
    <Sheet visible={visible} title={`Entregar #${order.orderNumber}`} onClose={onClose}>
      {mode === 'code' ? (
        <>
          <Text style={ui.body}>Pedile al comprador su código de entrega de 4 números. Lo tiene en ObraYa y en el mail del pedido.</Text>
          <TextInput
            value={code}
            onChangeText={(t) => setCode(t.replace(/\D/g, '').slice(0, 4))}
            keyboardType="number-pad"
            maxLength={4}
            placeholder="0000"
            accessibilityLabel="Código de entrega"
            style={styles.codeInput}
            autoFocus
          />
          {deliver.isError && <ErrorText>{apiError(deliver.error, 'No se pudo confirmar la entrega.')}</ErrorText>}
          <Button title="Confirmar entrega" tone="green" onPress={() => deliver.mutate()} loading={deliver.isPending} disabled={code.length !== 4} />
          <Button title="No tiene el código o lo recibió otra persona" tone="ghost" onPress={() => setMode('photo')} />
        </>
      ) : (
        <>
          <Text style={ui.body}>Sacale una foto a la mercadería entregada y contá quién la recibió. El comercio y ObraYa la pueden revisar.</Text>
          {photo ? <Image source={{ uri: photo.uri }} style={styles.preview} /> : null}
          <Button title={photo ? 'Sacar otra foto' : 'Sacar foto'} tone="neutral" onPress={async () => setPhoto(await takePhoto())} />
          <TextInput
            value={note}
            onChangeText={setNote}
            placeholder='Quién lo recibió. Ej: "Juan, encargado de la obra"'
            style={styles.input}
            multiline
          />
          {deliver.isError && <ErrorText>{apiError(deliver.error, 'No se pudo confirmar la entrega.')}</ErrorText>}
          <Button
            title="Confirmar entrega con foto"
            tone="green"
            onPress={() => deliver.mutate()}
            loading={deliver.isPending}
            disabled={!photo || note.trim().length < 5}
          />
          {attemptsLeft > 0 && <Button title="Volver al código" tone="ghost" onPress={() => setMode('code')} />}
        </>
      )}
    </Sheet>
  );
}

function FailSheet({ visible, order, onClose, onDone }: { visible: boolean; order: Order; onClose: () => void; onDone: () => void }) {
  const [reason, setReason] = useState<DeliveryFailureReason | null>(null);
  const [note, setNote] = useState('');
  const [photo, setPhoto] = useState<Photo | null>(null);

  const fail = useMutation({
    mutationFn: () => {
      const form = new FormData();
      form.append('reason', reason as string);
      if (note.trim()) form.append('note', note.trim());
      if (photo) form.append('photo', photoPart(photo));
      return api.post(`/delivery-orders/${order.id}/failed`, form, { headers: { 'Content-Type': 'multipart/form-data' } });
    },
    onSuccess: () => {
      onDone();
      onClose();
    },
  });

  return (
    <Sheet visible={visible} title="¿Qué pasó?" onClose={onClose}>
      {(Object.keys(DELIVERY_FAILURE_LABELS) as DeliveryFailureReason[]).map((r) => (
        <Pressable
          key={r}
          onPress={() => setReason(r)}
          accessibilityRole="radio"
          accessibilityState={{ checked: reason === r }}
          style={[styles.option, reason === r && styles.optionOn]}
        >
          <Text style={ui.body}>{DELIVERY_FAILURE_LABELS[r]}</Text>
        </Pressable>
      ))}
      <TextInput
        value={note}
        onChangeText={setNote}
        placeholder={reason === 'other' ? 'Contá qué pasó (obligatorio)' : 'Detalle (opcional)'}
        style={styles.input}
        multiline
      />
      {photo ? <Image source={{ uri: photo.uri }} style={styles.preview} /> : null}
      <Button title={photo ? 'Sacar otra foto' : 'Agregar foto (opcional)'} tone="neutral" onPress={async () => setPhoto(await takePhoto())} />
      {fail.isError && <ErrorText>{apiError(fail.error, 'No se pudo registrar.')}</ErrorText>}
      <Button
        title="Registrar que no se pudo entregar"
        tone="danger"
        onPress={() => fail.mutate()}
        loading={fail.isPending}
        disabled={!reason || (reason === 'other' && note.trim().length < 5)}
      />
      <Text style={ui.muted}>No se cobra el pedido. Después devolvé la mercadería al local.</Text>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.4)', justifyContent: 'flex-end' },
  sheet: { backgroundColor: colors.white, borderTopLeftRadius: 28, borderTopRightRadius: 28, padding: spacing.xl, maxHeight: '90%' },
  sheetHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  sheetTitle: { fontSize: 17, fontWeight: '800', color: colors.slate900 },
  close: { fontSize: 18, color: colors.slate400 },
  codeInput: {
    borderWidth: 2,
    borderColor: colors.slate200,
    borderRadius: 18,
    paddingVertical: 14,
    textAlign: 'center',
    fontSize: 34,
    fontWeight: '800',
    letterSpacing: 16,
  },
  input: { borderWidth: 1, borderColor: colors.slate200, borderRadius: 14, padding: spacing.md, minHeight: 60, textAlignVertical: 'top' },
  preview: { width: '100%', height: 180, borderRadius: 14 },
  option: { borderWidth: 1, borderColor: colors.slate200, borderRadius: 14, padding: spacing.md },
  optionOn: { borderColor: colors.red500, backgroundColor: '#fef2f2' },
});
