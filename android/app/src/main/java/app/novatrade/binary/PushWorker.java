package app.novatrade.binary;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.Build;

import androidx.annotation.NonNull;
import androidx.work.Constraints;
import androidx.work.ExistingPeriodicWorkPolicy;
import androidx.work.NetworkType;
import androidx.work.OneTimeWorkRequest;
import androidx.work.PeriodicWorkRequest;
import androidx.work.WorkManager;
import androidx.work.Worker;
import androidx.work.WorkerParameters;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.concurrent.TimeUnit;

/**
 * Background alerts for the WebView app (Web Push does not work inside a WebView).
 * Every ~15 min (WorkManager minimum) and each time the app opens it asks <site>/api/pushn/inbox with the device token the web app
 * gave us (NativeApp.setPushDevice), shows each queued alert as a system notification and acks it on the next call.
 * Tapping a notification opens MainActivity with the "link" extra (#/page?sec=...), which MainActivity forwards to NLINK.go().
 */
public class PushWorker extends Worker {
    static final String PREFS = "nt_push", WORK = "nt_push_poll", CH = "alerts";

    public PushWorker(@NonNull Context c, @NonNull WorkerParameters p) { super(c, p); }

    static Constraints net() { return new Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build(); }

    /** Save the device token and (re)schedule the periodic job. */
    static void enable(Context c, String token, String base) {
        c.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putString("dev", token).putString("base", base).apply();
        WorkManager wm = WorkManager.getInstance(c);
        wm.enqueueUniquePeriodicWork(WORK, ExistingPeriodicWorkPolicy.UPDATE,
            new PeriodicWorkRequest.Builder(PushWorker.class, 15, TimeUnit.MINUTES).setConstraints(net()).build());
        runNow(c);
    }

    static void disable(Context c) {
        c.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().clear().apply();
        WorkManager.getInstance(c).cancelUniqueWork(WORK);
    }

    /** One immediate check (app opened). */
    static void runNow(Context c) {
        if (c.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString("dev", "").isEmpty()) return;
        WorkManager.getInstance(c).enqueue(new OneTimeWorkRequest.Builder(PushWorker.class).setConstraints(net()).build());
    }

    @NonNull @Override
    public Result doWork() {
        Context c = getApplicationContext();
        SharedPreferences sp = c.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        String dev = sp.getString("dev", ""), base = sp.getString("base", "");
        if (dev.isEmpty() || base.isEmpty()) return Result.success();
        try {
            JSONObject req = new JSONObject().put("dev", dev).put("ack", sp.getLong("ack", 0));
            HttpURLConnection h = (HttpURLConnection) new URL(base + "api/pushn/inbox").openConnection();
            h.setRequestMethod("POST");
            h.setDoOutput(true);
            h.setConnectTimeout(10000); h.setReadTimeout(15000);
            h.setRequestProperty("Content-Type", "application/json");
            try (OutputStream o = h.getOutputStream()) { o.write(req.toString().getBytes("UTF-8")); }
            int code = h.getResponseCode();
            if (code == 404) { disable(c); return Result.success(); }          // device was removed on the server
            if (code != 200) return Result.retry();
            StringBuilder sb = new StringBuilder();
            try (InputStream in = h.getInputStream()) { byte[] b = new byte[4096]; int n; while ((n = in.read(b)) > 0) sb.append(new String(b, 0, n, "UTF-8")); }
            JSONArray items = new JSONObject(sb.toString()).optJSONArray("items");
            if (items == null) return Result.success();
            long last = sp.getLong("ack", 0);
            for (int i = 0; i < items.length(); i++) {
                JSONObject it = items.getJSONObject(i);
                long id = it.optLong("id", 0);
                if (id <= sp.getLong("ack", 0)) continue;
                if (!MainActivity.foreground) show(c, (int) (id % 100000) + 1000, it.optString("title", "NovaTrade"), it.optString("body", ""), it.optString("link", ""));
                if (id > last) last = id;
            }
            sp.edit().putLong("ack", last).apply();          // sent as "ack" on the next poll, which deletes these rows on the server
            return Result.success();
        } catch (Exception e) {
            return Result.retry();
        }
    }

    static void show(Context c, int id, String title, String body, String link) {
        try {
            NotificationManager nm = (NotificationManager) c.getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm == null) return;
            if (Build.VERSION.SDK_INT >= 33 && c.checkSelfPermission(android.Manifest.permission.POST_NOTIFICATIONS) != android.content.pm.PackageManager.PERMISSION_GRANTED) return;
            if (Build.VERSION.SDK_INT >= 26) nm.createNotificationChannel(new NotificationChannel(CH, "Account alerts", NotificationManager.IMPORTANCE_HIGH));
            Intent open = new Intent(c, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
            if (link != null && !link.isEmpty()) open.putExtra("link", link);
            PendingIntent pi = PendingIntent.getActivity(c, id, open, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
            Notification.Builder b = Build.VERSION.SDK_INT >= 26 ? new Notification.Builder(c, CH) : new Notification.Builder(c);
            b.setSmallIcon(R.drawable.ic_stat).setContentTitle(title).setContentText(body).setStyle(new Notification.BigTextStyle().bigText(body))
                .setAutoCancel(true).setContentIntent(pi);
            nm.notify(id, b.build());
        } catch (Exception ignored) {}
    }
}
