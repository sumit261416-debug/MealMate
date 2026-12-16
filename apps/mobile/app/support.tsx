import React, { useCallback, useEffect, useState } from 'react';
import { Linking, RefreshControl, StyleSheet, Text, View } from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import {
  Button,
  Card,
  Chip,
  colors,
  enter,
  Field,
  FormScrollView,
  type IconName,
  Loading,
  Notice,
  radius,
  Tap,
  useSheet,
  usePushReceived,
} from '@mealmate/ui';
import { CustomerContent, CustomerService, Order, SupportTicket, TicketStatus } from '@/lib/api';

const STATUS: Record<TicketStatus, { label: string; color: string; background: string }> = {
  open: { label: 'Open', color: colors.accent, background: colors.accentSoft },
  in_progress: { label: 'In progress', color: colors.info, background: colors.infoSoft },
  resolved: { label: 'Resolved', color: colors.brand, background: colors.brandSoft },
  closed: { label: 'Closed', color: colors.muted, background: colors.line },
};

const shortId = (id: string) => `#${id.slice(-6).toUpperCase()}`;
const formatDate = (iso: string) =>
  new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

export default function SupportScreen() {
  const alert = useSheet();
  // Opened from an order's details: that order is picked already.
  const params = useLocalSearchParams<{ orderId?: string }>();
  const [content, setContent] = useState<CustomerContent>();
  const [tickets, setTickets] = useState<SupportTicket[]>([]);
  const [orders, setOrders] = useState<Order[]>([]);
  const [error, setError] = useState<string>();
  const [refreshing, setRefreshing] = useState(false);

  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');
  const [orderId, setOrderId] = useState<string | undefined>(params.orderId);
  const [submitting, setSubmitting] = useState(false);

  const load = useCallback(async () => {
    try {
      const [data, list, recentOrders] = await Promise.all([
        CustomerService.getContent(),
        CustomerService.getTickets(),
        CustomerService.getOrders().catch(() => []),
      ]);
      setContent(data);
      setTickets(list);
      const recent = recentOrders.slice(0, 5);
      const picked = recentOrders.find((o) => o.id === params.orderId);
      setOrders(picked && !recent.includes(picked) ? [picked, ...recent.slice(0, 4)] : recent);
      setError(undefined);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load support');
    } finally {
      setRefreshing(false);
    }
  }, [params.orderId]);

  useEffect(() => {
    load();
  }, [load]);
  usePushReceived((data) => {
    if (data.type === 'ticket') load();
  });

  async function open(url: string) {
    try {
      await Linking.openURL(url);
    } catch {
      alert('Could not open', 'This action is not available on this device.');
    }
  }

  async function submit() {
    if (subject.trim().length < 3) {
      alert('Add a subject', 'Tell us in a few words what the issue is about.');
      return;
    }
    if (body.trim().length < 10) {
      alert('Describe the issue', 'Please add a few more details (at least 10 characters).');
      return;
    }
    setSubmitting(true);
    try {
      const ticket = await CustomerService.createTicket({ subject: subject.trim(), body: body.trim(), orderId });
      setTickets((current) => [ticket, ...current]);
      setSubject('');
      setBody('');
      setOrderId(undefined);
      alert('Ticket raised', `Your ticket ${shortId(ticket.id)} has been sent. Our team will get back to you.`);
    } catch (err) {
      alert('Could not raise ticket', err instanceof Error ? err.message : 'Please try again');
    } finally {
      setSubmitting(false);
    }
  }

  if (!content) return <Loading error={error} />;
  const { phone, whatsapp, email, hours, note } = content.support;
  const contacts: { icon: IconName; label: string; url: string }[] = [
    ...(phone ? [{ icon: 'call-outline' as const, label: 'Call', url: `tel:${phone.replace(/[\s-]/g, '')}` }] : []),
    ...(whatsapp
      ? [{ icon: 'logo-whatsapp' as const, label: 'WhatsApp', url: `https://wa.me/${whatsapp.replace(/\D/g, '')}` }]
      : []),
    ...(email ? [{ icon: 'mail-outline' as const, label: 'Email', url: `mailto:${email}` }] : []),
  ];

  return (
    <FormScrollView
      style={styles.scroll}
      contentContainerStyle={styles.content}
      automaticallyAdjustKeyboardInsets
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); load(); }} />}>
      <Card entering={enter(0)}>
        <Text style={styles.sectionTitle}>Contact us</Text>
        {hours ? (
          <View style={styles.hoursRow}>
            <Ionicons name="time-outline" size={16} color={colors.muted} />
            <Text style={styles.hoursText}>{hours}</Text>
          </View>
        ) : null}
        {contacts.length > 0 && (
          <View style={styles.contactRow}>
            {contacts.map((contact) => (
              <Tap key={contact.label} style={styles.contactButton} onPress={() => open(contact.url)}>
                <Ionicons name={contact.icon} size={20} color={colors.brand} />
                <Text style={styles.contactLabel}>{contact.label}</Text>
              </Tap>
            ))}
          </View>
        )}
        {note ? <Text style={styles.note}>{note}</Text> : null}
      </Card>

      <Card entering={enter(1)} style={styles.section}>
        <Text style={styles.sectionTitle}>Raise a ticket</Text>
        <Field
          label="Subject"
          placeholder="e.g. Tiffin arrived late"
          value={subject}
          onChangeText={setSubject}
          maxLength={120}
        />
        <Field
          label="What happened?"
          placeholder="Share the details so we can help quickly"
          value={body}
          onChangeText={setBody}
          maxLength={2000}
          multiline
        />
        {orders.length > 0 && (
          <View>
            <Text style={styles.label}>Related order (optional)</Text>
            <View style={styles.chips}>
              {orders.map((order) => (
                <Chip
                  key={order.id}
                  label={`${shortId(order.id)} · ${new Date(order.deliveryDate).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}`}
                  active={orderId === order.id}
                  onPress={() => setOrderId(orderId === order.id ? undefined : order.id)}
                />
              ))}
            </View>
          </View>
        )}
        <Button title="Submit ticket" icon="send-outline" onPress={submit} loading={submitting} />
      </Card>

      <Text style={styles.listTitle}>Your tickets</Text>
      {tickets.length === 0 ? (
        <Notice text="You have not raised any tickets yet." />
      ) : (
        tickets.map((ticket, i) => {
          const status = STATUS[ticket.status];
          return (
            <Card key={ticket.id} entering={enter(i + 2)} style={styles.ticket}>
              <View style={styles.ticketHeader}>
                <Text style={styles.ticketSubject} numberOfLines={1}>
                  {ticket.subject}
                </Text>
                <View style={[styles.badge, { backgroundColor: status.background }]}>
                  <Text style={[styles.badgeText, { color: status.color }]}>{status.label}</Text>
                </View>
              </View>
              <Text style={styles.ticketBody} numberOfLines={3}>
                {ticket.body}
              </Text>
              <Text style={styles.ticketMeta}>
                {shortId(ticket.id)} • {formatDate(ticket.createdAt)}
                {ticket.orderId ? ` • Order ${shortId(ticket.orderId)}` : ''}
              </Text>
            </Card>
          );
        })
      )}
    </FormScrollView>
  );
}

const styles = StyleSheet.create({
  scroll: { flex: 1, backgroundColor: colors.bg },
  content: { padding: 16, paddingBottom: 40 },
  section: { marginTop: 14 },
  sectionTitle: { fontSize: 16, fontWeight: '800', color: colors.text },
  hoursRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  hoursText: { fontSize: 13, color: colors.muted },
  contactRow: { flexDirection: 'row', gap: 10 },
  contactButton: {
    flex: 1,
    alignItems: 'center',
    gap: 4,
    paddingVertical: 12,
    borderRadius: radius.md,
    backgroundColor: colors.brandSoft,
  },
  contactLabel: { fontSize: 13, fontWeight: '700', color: colors.brand },
  note: { fontSize: 13, lineHeight: 19, color: colors.muted },
  label: { fontSize: 13, fontWeight: '700', color: colors.muted, marginBottom: 8 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  listTitle: { fontSize: 16, fontWeight: '800', color: colors.text, marginTop: 22, marginBottom: 10 },
  ticket: { marginBottom: 10, gap: 6 },
  ticketHeader: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  ticketSubject: { flex: 1, fontSize: 15, fontWeight: '700', color: colors.text },
  badge: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: radius.pill },
  badgeText: { fontSize: 11, fontWeight: '800' },
  ticketBody: { fontSize: 13, lineHeight: 18, color: colors.muted },
  ticketMeta: { fontSize: 11, color: colors.muted },
});
