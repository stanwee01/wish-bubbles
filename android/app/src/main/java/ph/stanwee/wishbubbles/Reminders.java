package ph.stanwee.wishbubbles;

import android.app.AlarmManager;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.Build;
import java.util.Calendar;
import org.json.JSONArray;

/**
 * Reminder notifications: "3 wishes still floating". Off by default; the person turns them on in Settings.
 * Uses an inexact alarm (no special permission), is skipped when the list is empty, and is set again after a restart.
 */
final class Reminders {
    static final String ACTION = "ph.stanwee.wishbubbles.REMIND", CHANNEL = "reminders";
    static final long DAY = 24L * 3600 * 1000;

    static SharedPreferences p(Context c) { return c.getSharedPreferences("reminders", Context.MODE_PRIVATE); }
    static boolean on(Context c) { return p(c).getBoolean("on", false); }
    static int every(Context c) { return p(c).getInt("every", 1); }
    static int hour(Context c) { return p(c).getInt("hour", 20); }

    static void save(Context c, boolean on, int every, int hour) {
        every = every == 3 || every == 7 ? every : 1;
        hour = Math.max(0, Math.min(23, hour));
        p(c).edit().putBoolean("on", on).putInt("every", every).putInt("hour", hour).putLong("last", 0).apply();
        schedule(c);
    }

    static void setWishes(Context c, int count, String topJson) {
        p(c).edit().putInt("count", Math.max(0, count)).putString("top", topJson == null ? "[]" : topJson).apply();
    }

    static PendingIntent alarm(Context c) {
        Intent i = new Intent(c, Receiver.class).setAction(ACTION);
        return PendingIntent.getBroadcast(c, 1, i, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
    }

    static void schedule(Context c) {
        AlarmManager am = (AlarmManager) c.getSystemService(Context.ALARM_SERVICE);
        if (am == null) return;
        PendingIntent pi = alarm(c);
        am.cancel(pi);
        if (!on(c)) return;
        long now = System.currentTimeMillis(), last = p(c).getLong("last", 0);
        Calendar t = Calendar.getInstance();
        t.set(Calendar.HOUR_OF_DAY, hour(c)); t.set(Calendar.MINUTE, 0); t.set(Calendar.SECOND, 0); t.set(Calendar.MILLISECOND, 0);
        while (t.getTimeInMillis() <= now + 60_000 || (last > 0 && t.getTimeInMillis() < last + every(c) * DAY - 3 * 3600_000L))
            t.add(Calendar.DAY_OF_MONTH, 1);
        am.set(AlarmManager.RTC_WAKEUP, t.getTimeInMillis(), pi);   // inexact: Android may shift it a little to save battery
    }

    static void show(Context c) {
        int n = p(c).getInt("count", 0);
        if (n <= 0) return;
        NotificationManager nm = c.getSystemService(NotificationManager.class);
        if (nm == null || !nm.areNotificationsEnabled()) return;
        if (Build.VERSION.SDK_INT >= 26 && nm.getNotificationChannel(CHANNEL) == null)
            nm.createNotificationChannel(new NotificationChannel(CHANNEL, "Wish reminders", NotificationManager.IMPORTANCE_DEFAULT));
        StringBuilder names = new StringBuilder();
        try {
            JSONArray a = new JSONArray(p(c).getString("top", "[]"));
            for (int i = 0; i < a.length(); i++) { if (i > 0) names.append(", "); names.append(a.getString(i)); }
            if (n > a.length() && a.length() > 0) names.append(" and more");
        } catch (Exception e) { /* names are optional */ }
        String title = n == 1 ? "1 wish still floating 🎈" : n + " wishes still floating 🎈";
        String text = names.length() > 0 ? names + " — still on your mind?" : "Take a peek at your list.";
        PendingIntent open = PendingIntent.getActivity(c, 2, new Intent(c, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
            PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        Notification.Builder b = Build.VERSION.SDK_INT >= 26 ? new Notification.Builder(c, CHANNEL) : new Notification.Builder(c);
        b.setSmallIcon(R.drawable.ic_stat_wish).setColor(0xFFFF5D73).setContentTitle(title).setContentText(text)
            .setStyle(new Notification.BigTextStyle().bigText(text)).setContentIntent(open).setAutoCancel(true);
        nm.notify(1, b.build());
    }

    /** Fires the reminder, and sets the alarm again after the phone restarts or the app updates. */
    public static class Receiver extends BroadcastReceiver {
        @Override public void onReceive(Context c, Intent i) {
            if (ACTION.equals(i.getAction())) {
                p(c).edit().putLong("last", System.currentTimeMillis()).apply();
                try { show(c); } catch (Exception e) { /* never crash on a reminder */ }
            }
            schedule(c);
        }
    }

    private Reminders() {}
}
