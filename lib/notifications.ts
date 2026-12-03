import { LocalNotifications } from '@capacitor/local-notifications';
import { PushNotifications } from '@capacitor/push-notifications';
import { dateOf, money } from '@/lib/format';
import { isNative, pushAvailable } from '@/lib/platform';
import type { Bucket } from '@/lib/types';

export type Reminders = { valuations: boolean; goals: boolean };

const STORED_REMINDERS = 'wealth:reminders';
const STORED_PUSH_TOKEN = 'wealth:pushToken';
const CHANNEL = 'reminders';
// Our notifications own fixed id ranges so a resync can cancel exactly them.
const VALUATION_ID = 100;
const GOAL_BASE = 2000;
const GOAL_LEAD_DAYS = 30;

export function readReminders(): Reminders {
  try {
    const stored = JSON.parse(localStorage.getItem(STORED_REMINDERS) || '{}');
    return {
      valuations: Boolean(stored.valuations),
      goals: Boolean(stored.goals),
    };
  } catch {
    return { valuations: false, goals: false };
  }
}

export function saveReminders(reminders: Reminders) {
  try {
    localStorage.setItem(STORED_REMINDERS, JSON.stringify(reminders));
  } catch {
    /* Reminders simply stay off. */
  }
}

export async function allowNotifications() {
  const current = await LocalNotifications.checkPermissions();
  if (current.display === 'granted') return true;
  const asked = await LocalNotifications.requestPermissions();
  return asked.display === 'granted';
}

// Replaces every reminder we own with the ones the settings and data call for.
// Goals hold no money: what is left is measured against their bucket's balance.
export async function syncReminders(reminders: Reminders, buckets: Bucket[]) {
  if (!isNative()) return;
  const pending = await LocalNotifications.getPending();
  const ours = pending.notifications.filter((item) => item.id >= VALUATION_ID);
  if (ours.length)
    await LocalNotifications.cancel({
      notifications: ours.map((item) => ({ id: item.id })),
    });
  if (!reminders.valuations && !reminders.goals) return;
  if ((await LocalNotifications.checkPermissions()).display !== 'granted')
    return;
  await LocalNotifications.createChannel({
    id: CHANNEL,
    name: 'Lembretes',
    description: 'Lembretes para registar valores e acompanhar objetivos.',
    importance: 3,
  });
  const now = Date.now();
  const scheduled = [];
  if (reminders.valuations)
    scheduled.push({
      id: VALUATION_ID,
      channelId: CHANNEL,
      title: 'Hora de atualizar os investimentos',
      body: 'Regista quanto valem hoje as tuas contas de investimento.',
      schedule: { on: { day: 1, hour: 10, minute: 0 }, allowWhileIdle: true },
      // Inexact is plenty for reminders, and asking for exact alarms would
      // send the user to the system "Alarms & reminders" screen.
      isExactNotification: false,
      extra: { kind: 'valuations' },
    });
  if (reminders.goals)
    buckets
      .flatMap((bucket) => bucket.goals.map((goal) => ({ bucket, goal })))
      .forEach(({ bucket, goal }, index) => {
        const left = Number(goal.goalAmount) - Number(bucket.currentAmount);
        if (!goal.goalObjective || left <= 0) return;
        const at = dateOf(goal.goalObjective);
        at.setDate(at.getDate() - GOAL_LEAD_DAYS);
        at.setHours(10, 0, 0, 0);
        if (at.getTime() <= now) return;
        const name = bucket.name || 'objetivo';
        scheduled.push({
          id: GOAL_BASE + index,
          channelId: CHANNEL,
          title: `Faltam ${GOAL_LEAD_DAYS} dias para ${name}`,
          body: `Ainda faltam ${money(left)} para chegares a ${money(goal.goalAmount)}.`,
          schedule: { at, allowWhileIdle: true },
          // Inexact is plenty for reminders, and asking for exact alarms would
          // send the user to the system "Alarms & reminders" screen.
          isExactNotification: false,
          extra: { kind: 'goal', bucketId: bucket.id },
        });
      });
  if (scheduled.length)
    await LocalNotifications.schedule({ notifications: scheduled });
}

export function storedPushToken() {
  try {
    return localStorage.getItem(STORED_PUSH_TOKEN) || '';
  } catch {
    return '';
  }
}

// Asks for permission and registers with FCM. The token is kept locally until
// wealth-service has an endpoint to receive it.
export async function enablePush(): Promise<string> {
  if (!pushAvailable())
    throw new Error('As notificações push ainda não estão configuradas.');
  const permission = await PushNotifications.requestPermissions();
  if (permission.receive !== 'granted')
    throw new Error('Sem permissão para notificações.');
  const token = new Promise<string>((resolve, reject) => {
    void PushNotifications.addListener('registration', (result) =>
      resolve(result.value),
    );
    void PushNotifications.addListener('registrationError', (problem) =>
      reject(new Error(problem.error)),
    );
  });
  await PushNotifications.register();
  const value = await token;
  try {
    localStorage.setItem(STORED_PUSH_TOKEN, value);
  } catch {
    /* The token can be fetched again on the next registration. */
  }
  return value;
}
