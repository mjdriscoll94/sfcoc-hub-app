import type { User } from 'firebase/auth';

export async function queueAnnouncementMobileAlert(user: User | null, id: string) {
  if (!user) return;
  try {
    const token = await user.getIdToken();
    const response = await fetch('/api/admin/announcements/mobile-alert', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ id }),
    });
    if (!response.ok) console.error('Phone alert could not be queued.');
  } catch {
    console.error('Phone alert could not be queued.');
  }
}
