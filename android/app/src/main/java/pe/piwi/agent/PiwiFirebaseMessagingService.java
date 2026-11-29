package pe.piwi.agent;

import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Intent;
import android.os.Build;
import android.util.Log;
import androidx.core.app.NotificationCompat;
import androidx.core.content.ContextCompat;
import com.google.firebase.messaging.FirebaseMessagingService;
import com.google.firebase.messaging.RemoteMessage;

public class PiwiFirebaseMessagingService extends FirebaseMessagingService {

    private static final String TAG = "PiwiFCM";
    private static final String CHANNEL_ID = "piwi_fcm_channel";
    private static final String CASES_CHANNEL_ID = "piwi_cases_channel";
    private static final int PUSH_TTL_SECONDS = 300; // 5 minutos fallback
    private static final int CASE_ALARM_PLAYS = 3;   // una incidencia suena 3 veces (la orden, hasta atenderla)

    @Override
    public void onMessageReceived(RemoteMessage remoteMessage) {
        super.onMessageReceived(remoteMessage);
        Log.d(TAG, "FCM recibido: " + remoteMessage.getData());

        String type         = remoteMessage.getData().get("type");
        String title        = remoteMessage.getData().get("title");
        String body         = remoteMessage.getData().get("body");
        String orderUuid    = remoteMessage.getData().get("orderUuid");
        String expiresAtStr = remoteMessage.getData().get("pushExpiresAt");
        String createdAtStr = remoteMessage.getData().get("pushCreatedAt");

        // ── CANCEL_ORDER: detener alarma si está sonando ────────────
        if ("CANCEL_ORDER".equals(type)) {
            Log.d(TAG, "CANCEL_ORDER recibido — deteniendo AlarmService. orderUuid=" + orderUuid);
            // Se recuerda: si "orden nueva" de esta misma orden llega después, no debe sonar
            AlarmGuard.markCancelled(this, orderUuid);
            stopService(new Intent(this, AlarmService.class));
            return;
        }

        // ── WB_CASE_UPDATED: Piwi escribió o cambió una incidencia del local (workboard) ──
        // Suena como una orden (mismo audio y volumen) pero solo 3 veces; si hay una orden sonando, no la corta.
        if ("WB_CASE_UPDATED".equals(type)) {
            if (!AlarmService.orderRinging) {
                Intent alarmIntent = new Intent(this, AlarmService.class);
                alarmIntent.putExtra("title", title != null ? title : "Piwi te escribió");
                alarmIntent.putExtra("body",  body  != null ? body  : "Toca para ver la incidencia");
                alarmIntent.putExtra(AlarmService.EXTRA_PLAYS, CASE_ALARM_PLAYS);
                ContextCompat.startForegroundService(this, alarmIntent);
            }
            showCaseNotification(title, body);
            PiwiPlugin.emitCaseUpdated(); // con la app abierta, la lista se recarga al instante
            return;
        }

        // ── ORDER_CHAT_MESSAGE: el cliente escribió en el chat del pedido (utils-backend) ──
        // Notificación normal (sin la alarma de pedidos); al tocarla abre la orden en la pestaña Chat.
        if ("ORDER_CHAT_MESSAGE".equals(type)) {
            showChatNotification(title, body, orderUuid);
            return;
        }

        boolean isNewOrder = "NEW_ORDER".equals(type) || type == null;
        if (!isNewOrder) return;

        // ── La orden ya fue cancelada (el aviso de cancelación llegó primero) ──
        if (AlarmGuard.isCancelled(this, orderUuid)) {
            Log.d(TAG, "Orden ya cancelada — ignorando alarma. orderUuid=" + orderUuid);
            return;
        }

        // ── Verificar si el push sigue vigente ──────────────────────
        long nowSeconds = System.currentTimeMillis() / 1000;

        if (expiresAtStr != null && !expiresAtStr.isEmpty()) {
            try {
                long expiresAt = Long.parseLong(expiresAtStr);
                if (nowSeconds > expiresAt) {
                    Log.d(TAG, "Push expirado — ignorando alarma. expiresAt=" + expiresAt + " now=" + nowSeconds);
                    return; // Push caducado: no sonar, no notificar
                }
            } catch (NumberFormatException e) {
                Log.w(TAG, "pushExpiresAt inválido: " + expiresAtStr);
            }
        } else if (createdAtStr != null && !createdAtStr.isEmpty()) {
            // Fallback: si no hay expiresAt, calcular desde createdAt
            try {
                long createdAt = Long.parseLong(createdAtStr);
                if (nowSeconds > createdAt + PUSH_TTL_SECONDS) {
                    Log.d(TAG, "Push expirado (fallback TTL) — ignorando alarma.");
                    return;
                }
            } catch (NumberFormatException e) {
                Log.w(TAG, "pushCreatedAt inválido: " + createdAtStr);
            }
        }
        // ────────────────────────────────────────────────────────────

        Log.d(TAG, "Push vigente — lanzando AlarmService. orderUuid=" + orderUuid);

        // 1. Lanzar AlarmService (sonido + vibración en bucle)
        Intent alarmIntent = new Intent(this, AlarmService.class);
        alarmIntent.putExtra("title", title != null ? title : "Nueva orden recibida");
        alarmIntent.putExtra("body",  body  != null ? body  : "Toca para ver la orden");
        ContextCompat.startForegroundService(this, alarmIntent);

        // 2. Notificación tappable → abre app con el uuid
        showOrderNotification(title, body, orderUuid);
    }

    private void showOrderNotification(String title, String body, String orderUuid) {
        createNotificationChannel();

        Intent openIntent = new Intent(this, MainActivity.class);
        openIntent.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        if (orderUuid != null) {
            openIntent.putExtra("orderUuid", orderUuid);
        }

        PendingIntent pendingIntent = PendingIntent.getActivity(
                this, 0, openIntent,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );

        NotificationCompat.Builder builder = new NotificationCompat.Builder(this, CHANNEL_ID)
                .setContentTitle(title != null ? title : "Nueva orden recibida")
                .setContentText(body  != null ? body  : "Toca para ver la orden")
                .setSmallIcon(android.R.drawable.ic_dialog_info)
                .setContentIntent(pendingIntent)
                .setPriority(NotificationCompat.PRIORITY_HIGH)
                .setAutoCancel(true);

        NotificationManager nm = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
        if (nm != null) nm.notify(1002, builder.build());
    }

    private static final String CHAT_CHANNEL_ID = "piwi_chat";

    private void showChatNotification(String title, String body, String orderUuid) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationChannel channel = new NotificationChannel(
                    CHAT_CHANNEL_ID, "Mensajes de clientes", NotificationManager.IMPORTANCE_HIGH
            );
            NotificationManager nm = getSystemService(NotificationManager.class);
            if (nm != null) nm.createNotificationChannel(channel);
        }
        Intent openIntent = new Intent(this, MainActivity.class);
        openIntent.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        if (orderUuid != null) {
            openIntent.putExtra("orderUuid", orderUuid);
            openIntent.putExtra("openTab", "chat");
        }
        int requestCode = orderUuid != null ? orderUuid.hashCode() : 1003;
        PendingIntent pendingIntent = PendingIntent.getActivity(
                this, requestCode, openIntent,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );
        NotificationCompat.Builder builder = new NotificationCompat.Builder(this, CHAT_CHANNEL_ID)
                .setContentTitle(title != null ? title : "Nuevo mensaje del cliente")
                .setContentText(body != null ? body : "Toca para ver el chat del pedido")
                .setStyle(new NotificationCompat.BigTextStyle().bigText(body != null ? body : ""))
                .setSmallIcon(android.R.drawable.ic_dialog_email)
                .setContentIntent(pendingIntent)
                .setPriority(NotificationCompat.PRIORITY_HIGH)
                .setAutoCancel(true);
        NotificationManager nm = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
        if (nm != null) nm.notify(requestCode, builder.build());
    }

    private void showCaseNotification(String title, String body) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationChannel channel = new NotificationChannel(
                    CASES_CHANNEL_ID, "Incidencias", NotificationManager.IMPORTANCE_HIGH
            );
            NotificationManager nm = getSystemService(NotificationManager.class);
            if (nm != null) nm.createNotificationChannel(channel);
        }

        Intent openIntent = new Intent(this, MainActivity.class);
        openIntent.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        PendingIntent pendingIntent = PendingIntent.getActivity(
                this, 1, openIntent,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );

        NotificationCompat.Builder builder = new NotificationCompat.Builder(this, CASES_CHANNEL_ID)
                .setContentTitle(title != null ? title : "Piwi te escribió")
                .setContentText(body != null ? body : "Toca para ver la incidencia")
                .setStyle(new NotificationCompat.BigTextStyle().bigText(body))
                .setSmallIcon(android.R.drawable.ic_dialog_info)
                .setContentIntent(pendingIntent)
                .setPriority(NotificationCompat.PRIORITY_HIGH)
                .setAutoCancel(true);

        NotificationManager nm = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
        if (nm != null) nm.notify(1003, builder.build());
    }

    private void createNotificationChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationChannel channel = new NotificationChannel(
                    CHANNEL_ID, "Órdenes nuevas", NotificationManager.IMPORTANCE_HIGH
            );
            NotificationManager nm = getSystemService(NotificationManager.class);
            if (nm != null) nm.createNotificationChannel(channel);
        }
    }

    @Override
    public void onNewToken(String token) {
        super.onNewToken(token);
        Log.d(TAG, "Nuevo FCM token: " + token);
    }
}