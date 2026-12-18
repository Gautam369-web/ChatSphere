package app.chatsphere.mobile;

import android.Manifest;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.media.AudioAttributes;
import android.media.RingtoneManager;
import android.net.Uri;
import android.os.Build;
import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import androidx.core.app.Person;
import androidx.core.app.RemoteInput;
import androidx.core.content.ContextCompat;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import org.json.JSONArray;
import org.json.JSONObject;

final class ChatSphereNotificationHelper {
    static final String NOTIFICATION_CHANNEL_ID = "chatsphere_messages";
    static final String CALL_CHANNEL_ID = "chatsphere_calls_v1";
    static final String EXTRA_CONVERSATION_ID = "conversationId";
    static final String ACTION_FCM_TOKEN = "app.chatsphere.mobile.FCM_TOKEN";
    static final String EXTRA_FCM_TOKEN = "token";
    static final String ACTION_FCM_MESSAGE = "app.chatsphere.mobile.FCM_MESSAGE";
    static final String ACTION_FCM_CALL = "app.chatsphere.mobile.FCM_CALL";
    static final String ACTION_FCM_CALL_ENDED = "app.chatsphere.mobile.FCM_CALL_ENDED";
    static final String ACTION_MARK_READ = "app.chatsphere.mobile.ACTION_MARK_READ";
    static final String ACTION_REPLY_MESSAGE = "app.chatsphere.mobile.ACTION_REPLY_MESSAGE";
    static final String ACTION_DECLINE_CALL = "app.chatsphere.mobile.ACTION_DECLINE_CALL";
    static final String EXTRA_RECIPIENT_ID = "recipientId";
    static final String EXTRA_READ_TOKEN = "readToken";
    static final String EXTRA_REPLY_TOKEN = "replyToken";
    static final String KEY_TEXT_REPLY = "key_text_reply";
    static final String EXTRA_BASE_ORIGIN = "baseOrigin";
    static final String EXTRA_CALL_ID = "callId";
    static final String EXTRA_CALLER_ID = "callerId";
    static final String EXTRA_CALLER_NAME = "callerName";
    static final String EXTRA_CALLER_USERNAME = "callerUsername";
    static final String EXTRA_CALLER_IMAGE = "callerImage";
    static final String EXTRA_CALL_TYPE = "callType";
    static final String EXTRA_CALL_ACTION = "callAction";
    static final String EXTRA_CALL_TOKEN = "callToken";
    static final String DEFAULT_ORIGIN = "https://dosox.vercel.app";

    private static final String PREFS_NAME = "chatsphere_notif_prefs";
    private static final String KEY_FCM_TOKEN = "fcm_token";
    private static final String KEY_ASKED_NOTIF_PERM = "asked_notif_perm";
    private static final String KEY_BASE_ORIGIN = "base_origin";
    private static final String KEY_SEEN_IDS = "seen_message_ids";
    private static final String KEY_ACTIVE_CALL_ID = "active_call_id";
    private static final String KEY_ACTIVE_CALL_NOTIF_ID = "active_call_notif_id";
    private static final String KEY_LINES_PREFIX = "lines_";
    private static final String KEY_COUNT_PREFIX = "count_";
    private static final int MAX_STACK_LINES = 6;
    private static final int MAX_SEEN_IDS = 50;
    private static final Object STACK_LOCK = new Object();
    private static volatile boolean appInForeground = false;
    private static volatile String activeConversationId = "";

    private ChatSphereNotificationHelper() {}

    static void setAppForeground(boolean foreground) {
        appInForeground = foreground;
    }

    static boolean isAppInForeground() {
        return appInForeground;
    }

    static void setActiveConversationId(String conversationId) {
        activeConversationId = conversationId != null ? conversationId.trim() : "";
    }

    static String getActiveConversationId() {
        return activeConversationId;
    }

    static void createChannel(Context context) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        NotificationManager manager = context.getSystemService(NotificationManager.class);
        if (manager == null) return;
        NotificationChannel channel = new NotificationChannel(
            NOTIFICATION_CHANNEL_ID,
            "Messages",
            NotificationManager.IMPORTANCE_HIGH
        );
        channel.setDescription("Incoming ChatSphere messages and calls");
        channel.enableVibration(true);
        channel.setLockscreenVisibility(NotificationCompat.VISIBILITY_PRIVATE);
        manager.createNotificationChannel(channel);
        createCallChannel(context);
    }

    static void createCallChannel(Context context) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        NotificationManager manager = context.getSystemService(NotificationManager.class);
        if (manager == null || manager.getNotificationChannel(CALL_CHANNEL_ID) != null) return;
        NotificationChannel callChannel = new NotificationChannel(
            CALL_CHANNEL_ID,
            "Incoming Calls",
            NotificationManager.IMPORTANCE_HIGH
        );
        callChannel.setDescription("Ringing ChatSphere voice and video calls");
        Uri ringtoneUri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_RINGTONE);
        if (ringtoneUri != null) {
            AudioAttributes audioAttrs = new AudioAttributes.Builder()
                .setUsage(AudioAttributes.USAGE_NOTIFICATION_RINGTONE)
                .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                .build();
            callChannel.setSound(ringtoneUri, audioAttrs);
        }
        callChannel.enableVibration(true);
        callChannel.setVibrationPattern(new long[] { 0, 800, 600, 800, 600 });
        callChannel.enableLights(true);
        callChannel.setLightColor(0xFF9102E0);
        callChannel.setLockscreenVisibility(NotificationCompat.VISIBILITY_PUBLIC);
        manager.createNotificationChannel(callChannel);
    }

    static boolean hasPermission(Context context) {
        if (!NotificationManagerCompat.from(context).areNotificationsEnabled()) {
            return false;
        }
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) return true;
        return (
            ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) ==
            PackageManager.PERMISSION_GRANTED
        );
    }

    static boolean wasPermissionAsked(Context context) {
        return context
            .getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            .getBoolean(KEY_ASKED_NOTIF_PERM, false);
    }

    static void markPermissionAsked(Context context) {
        context
            .getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            .edit()
            .putBoolean(KEY_ASKED_NOTIF_PERM, true)
            .apply();
    }

    static void saveOrigin(Context context, String origin) {
        if (origin == null || !origin.startsWith("https://")) return;
        context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            .edit()
            .putString(KEY_BASE_ORIGIN, origin)
            .apply();
    }

    static String getSavedOrigin(Context context) {
        String val = context
            .getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            .getString(KEY_BASE_ORIGIN, DEFAULT_ORIGIN);
        return (val != null && val.startsWith("https://")) ? val : DEFAULT_ORIGIN;
    }

    static void saveFcmToken(Context context, String token) {
        if (token == null || token.trim().isEmpty()) return;
        context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            .edit()
            .putString(KEY_FCM_TOKEN, token.trim())
            .apply();
    }

    static String getFcmToken(Context context) {
        String token = context
            .getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            .getString(KEY_FCM_TOKEN, "");
        return token != null ? token : "";
    }

    static boolean showStackedNotification(
        Context context,
        String title,
        String baseTitle,
        String lineText,
        String body,
        String conversationId,
        String messageId,
        String recipientId,
        String readToken,
        String replyToken,
        String baseOrigin
    ) {
        if (!hasPermission(context)) return false;
        createChannel(context);
        NotificationManager manager = context.getSystemService(NotificationManager.class);
        if (manager == null) return false;

        String cleanConvId = conversationId != null ? conversationId.trim() : "";
        String cleanMsgId = messageId != null ? messageId.trim() : "";
        String cleanTitle = title != null && !title.isEmpty() ? title : "ChatSphere";
        String cleanBaseTitle = baseTitle != null && !baseTitle.isEmpty() ? baseTitle : cleanTitle;
        String cleanBody = body != null && !body.isEmpty() ? body : "New message";
        String cleanLine = lineText != null && !lineText.isEmpty() ? lineText : cleanBody;

        JSONArray linesToShow = new JSONArray();
        int totalCount = 1;

        synchronized (STACK_LOCK) {
            SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
            JSONArray seenIds = parseJsonArray(prefs.getString(KEY_SEEN_IDS, "[]"));
            if (!cleanMsgId.isEmpty() && arrayContains(seenIds, cleanMsgId)) {
                return false;
            }
            if (!cleanMsgId.isEmpty()) {
                seenIds.put(cleanMsgId);
                seenIds = tailJsonArray(seenIds, MAX_SEEN_IDS);
            }

            SharedPreferences.Editor editor = prefs.edit().putString(KEY_SEEN_IDS, seenIds.toString());

            if (!cleanConvId.isEmpty()) {
                JSONArray prevLines = parseJsonArray(
                    prefs.getString(KEY_LINES_PREFIX + cleanConvId, "[]")
                );
                int prevCount = prefs.getInt(KEY_COUNT_PREFIX + cleanConvId, prevLines.length());
                prevLines.put(cleanLine);
                linesToShow = tailJsonArray(prevLines, MAX_STACK_LINES);
                totalCount = prevCount + 1;
                editor.putString(KEY_LINES_PREFIX + cleanConvId, linesToShow.toString());
                editor.putInt(KEY_COUNT_PREFIX + cleanConvId, totalCount);
            } else {
                linesToShow.put(cleanLine);
            }
            editor.apply();
        }

        int notifId =
            !cleanConvId.isEmpty()
                ? cleanConvId.hashCode()
                : (int) (System.currentTimeMillis() & 0x7fffffff);

        Intent tapIntent = new Intent(context, MainActivity.class);
        tapIntent.addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        if (!cleanConvId.isEmpty()) {
            tapIntent.putExtra(EXTRA_CONVERSATION_ID, cleanConvId);
        }
        PendingIntent contentIntent = PendingIntent.getActivity(
            context,
            notifId,
            tapIntent,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );

        String displayTitle =
            totalCount > 1 ? cleanBaseTitle + " (" + totalCount + " messages)" : cleanTitle;

        NotificationCompat.Builder builder = new NotificationCompat.Builder(
            context,
            NOTIFICATION_CHANNEL_ID
        )
            .setSmallIcon(R.drawable.ic_stat_chatsphere)
            .setColor(0xFF9102E0)
            .setContentTitle(displayTitle)
            .setContentText(cleanBody)
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setCategory(NotificationCompat.CATEGORY_MESSAGE)
            .setVisibility(NotificationCompat.VISIBILITY_PRIVATE)
            .setDefaults(NotificationCompat.DEFAULT_ALL)
            .setNumber(totalCount)
            .setAutoCancel(true)
            .setContentIntent(contentIntent);

        if (totalCount > 1 && linesToShow.length() > 1) {
            NotificationCompat.InboxStyle inbox = new NotificationCompat.InboxStyle()
                .setBigContentTitle(displayTitle)
                .setSummaryText(totalCount + " unread messages");
            for (int i = 0; i < linesToShow.length(); i++) {
                String line = linesToShow.optString(i, "");
                if (!line.isEmpty()) inbox.addLine(line);
            }
            builder.setStyle(inbox);
        } else {
            builder.setStyle(new NotificationCompat.BigTextStyle().bigText(cleanBody));
        }

        if (!cleanConvId.isEmpty()) {
            Intent readIntent = new Intent(context, NotificationActionReceiver.class);
            readIntent.setAction(ACTION_MARK_READ);
            readIntent.putExtra(EXTRA_CONVERSATION_ID, cleanConvId);
            if (recipientId != null && !recipientId.isEmpty()) {
                readIntent.putExtra(EXTRA_RECIPIENT_ID, recipientId);
            }
            if (readToken != null && !readToken.isEmpty()) {
                readIntent.putExtra(EXTRA_READ_TOKEN, readToken);
            }
            String safeOrigin =
                baseOrigin != null && baseOrigin.startsWith("https://")
                    ? baseOrigin
                    : getSavedOrigin(context);
            readIntent.putExtra(EXTRA_BASE_ORIGIN, safeOrigin);

            PendingIntent readPending = PendingIntent.getBroadcast(
                context,
                notifId ^ 0x13572468,
                readIntent,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
            );
            builder.addAction(0, "Mark as read", readPending);

            if (
                recipientId != null &&
                !recipientId.isEmpty() &&
                replyToken != null &&
                !replyToken.isEmpty()
            ) {
                RemoteInput remoteInput = new RemoteInput.Builder(KEY_TEXT_REPLY)
                    .setLabel("Reply")
                    .build();
                Intent replyIntent = new Intent(context, NotificationActionReceiver.class);
                replyIntent.setAction(ACTION_REPLY_MESSAGE);
                replyIntent.putExtra(EXTRA_CONVERSATION_ID, cleanConvId);
                replyIntent.putExtra(EXTRA_RECIPIENT_ID, recipientId);
                replyIntent.putExtra(EXTRA_REPLY_TOKEN, replyToken);
                replyIntent.putExtra(EXTRA_BASE_ORIGIN, safeOrigin);

                int replyFlags = PendingIntent.FLAG_UPDATE_CURRENT;
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                    replyFlags |= PendingIntent.FLAG_MUTABLE;
                }
                PendingIntent replyPending = PendingIntent.getBroadcast(
                    context,
                    notifId ^ 0x76543210,
                    replyIntent,
                    replyFlags
                );
                NotificationCompat.Action replyAction = new NotificationCompat.Action.Builder(
                    0,
                    "Reply",
                    replyPending
                )
                    .addRemoteInput(remoteInput)
                    .setAllowGeneratedReplies(true)
                    .build();
                builder.addAction(replyAction);
            }
        }

        manager.notify(notifId, builder.build());
        return true;
    }

    static boolean showIncomingCallNotification(
        Context context,
        String callId,
        String callerId,
        String callerName,
        String callerUsername,
        String callerImage,
        String callType,
        String conversationId,
        String recipientId,
        String callToken,
        String baseOrigin
    ) {
        if (!hasPermission(context)) return false;
        createChannel(context);
        NotificationManager manager = context.getSystemService(NotificationManager.class);
        if (manager == null) return false;

        String cleanCallId =
            callId != null && !callId.trim().isEmpty()
                ? callId.trim()
                : String.valueOf(System.currentTimeMillis());
        String cleanCallerName =
            callerName != null && !callerName.trim().isEmpty()
                ? callerName.trim()
                : (callerUsername != null && !callerUsername.trim().isEmpty() ? callerUsername.trim() : "Caller");
        String cleanCallType = "video".equalsIgnoreCase(callType) ? "video" : "audio";
        String cleanConvId = conversationId != null ? conversationId.trim() : "";

        // Ensure at most one ringing banner at a time
        cancelIncomingCall(context, null);

        int notifId = ("call:" + cleanCallId).hashCode();
        context
            .getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            .edit()
            .putString(KEY_ACTIVE_CALL_ID, cleanCallId)
            .putInt(KEY_ACTIVE_CALL_NOTIF_ID, notifId)
            .apply();

        Intent openIntent = new Intent(context, MainActivity.class);
        openIntent.setAction("app.chatsphere.mobile.OPEN_CALL_" + cleanCallId);
        openIntent.addFlags(
            Intent.FLAG_ACTIVITY_NEW_TASK |
            Intent.FLAG_ACTIVITY_SINGLE_TOP |
            Intent.FLAG_ACTIVITY_CLEAR_TOP
        );
        openIntent.putExtra(EXTRA_CALL_ID, cleanCallId);
        openIntent.putExtra(EXTRA_CALLER_ID, callerId != null ? callerId : "");
        openIntent.putExtra(EXTRA_CALLER_NAME, cleanCallerName);
        openIntent.putExtra(EXTRA_CALLER_USERNAME, callerUsername != null ? callerUsername : "");
        openIntent.putExtra(EXTRA_CALLER_IMAGE, callerImage != null ? callerImage : "");
        openIntent.putExtra(EXTRA_CALL_TYPE, cleanCallType);
        openIntent.putExtra(EXTRA_CONVERSATION_ID, cleanConvId);
        openIntent.putExtra(EXTRA_CALL_ACTION, "open");
        PendingIntent contentPending = PendingIntent.getActivity(
            context,
            notifId,
            openIntent,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );

        Intent answerIntent = new Intent(context, MainActivity.class);
        answerIntent.setAction("app.chatsphere.mobile.ANSWER_CALL_" + cleanCallId);
        answerIntent.addFlags(
            Intent.FLAG_ACTIVITY_NEW_TASK |
            Intent.FLAG_ACTIVITY_SINGLE_TOP |
            Intent.FLAG_ACTIVITY_CLEAR_TOP
        );
        answerIntent.putExtra(EXTRA_CALL_ID, cleanCallId);
        answerIntent.putExtra(EXTRA_CALLER_ID, callerId != null ? callerId : "");
        answerIntent.putExtra(EXTRA_CALLER_NAME, cleanCallerName);
        answerIntent.putExtra(EXTRA_CALLER_USERNAME, callerUsername != null ? callerUsername : "");
        answerIntent.putExtra(EXTRA_CALLER_IMAGE, callerImage != null ? callerImage : "");
        answerIntent.putExtra(EXTRA_CALL_TYPE, cleanCallType);
        answerIntent.putExtra(EXTRA_CONVERSATION_ID, cleanConvId);
        answerIntent.putExtra(EXTRA_CALL_ACTION, "answer");
        PendingIntent answerPending = PendingIntent.getActivity(
            context,
            notifId ^ 0x11223344,
            answerIntent,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );

        Intent declineIntent = new Intent(context, NotificationActionReceiver.class);
        declineIntent.setAction(ACTION_DECLINE_CALL);
        declineIntent.putExtra(EXTRA_CALL_ID, cleanCallId);
        declineIntent.putExtra(EXTRA_CALLER_ID, callerId != null ? callerId : "");
        declineIntent.putExtra(EXTRA_RECIPIENT_ID, recipientId != null ? recipientId : "");
        declineIntent.putExtra(EXTRA_CONVERSATION_ID, cleanConvId);
        declineIntent.putExtra(EXTRA_CALL_TOKEN, callToken != null ? callToken : "");
        String safeOrigin =
            baseOrigin != null && baseOrigin.startsWith("https://")
                ? baseOrigin
                : getSavedOrigin(context);
        declineIntent.putExtra(EXTRA_BASE_ORIGIN, safeOrigin);
        PendingIntent declinePending = PendingIntent.getBroadcast(
            context,
            notifId ^ 0x24681357,
            declineIntent,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );

        String subtitle =
            "video".equals(cleanCallType)
                ? "Incoming ChatSphere video call"
                : "Incoming ChatSphere voice call";

        NotificationCompat.Builder builder = new NotificationCompat.Builder(context, CALL_CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_stat_chatsphere)
            .setColor(0xFF9102E0)
            .setContentTitle(cleanCallerName)
            .setContentText(subtitle)
            .setPriority(NotificationCompat.PRIORITY_MAX)
            .setCategory(NotificationCompat.CATEGORY_CALL)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setOngoing(true)
            .setAutoCancel(false)
            .setTimeoutAfter(58_000L)
            .setContentIntent(contentPending);

        boolean canUseFsi =
            Build.VERSION.SDK_INT < Build.VERSION_CODES.UPSIDE_DOWN_CAKE ||
            manager.canUseFullScreenIntent();
        if (canUseFsi) {
            builder.setFullScreenIntent(contentPending, true);
        }

        boolean styledAsCall = false;
        if (canUseFsi) {
            try {
                Person callerPerson = new Person.Builder()
                    .setName(cleanCallerName)
                    .setImportant(true)
                    .build();
                builder.setStyle(
                    NotificationCompat.CallStyle.forIncomingCall(
                        callerPerson,
                        declinePending,
                        answerPending
                    ).setIsVideo("video".equals(cleanCallType))
                );
                styledAsCall = true;
            } catch (Throwable ignored) {
                styledAsCall = false;
            }
        }
        if (!styledAsCall) {
            builder.addAction(0, "Decline", declinePending);
            builder.addAction(0, "Answer", answerPending);
        }

        Notification notif = builder.build();
        notif.flags |= Notification.FLAG_INSISTENT;
        manager.notify(notifId, notif);
        return true;
    }

    static boolean cancelIncomingCall(Context context, String callId) {
        SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        String activeCallId = prefs.getString(KEY_ACTIVE_CALL_ID, "");
        int activeNotifId = prefs.getInt(KEY_ACTIVE_CALL_NOTIF_ID, 0);
        String targetCallId = callId != null ? callId.trim() : "";

        boolean matched =
            activeNotifId != 0 &&
            (targetCallId.isEmpty() || targetCallId.equals(activeCallId));

        NotificationManager manager = context.getSystemService(NotificationManager.class);
        if (matched) {
            if (manager != null) {
                manager.cancel(activeNotifId);
            }
            prefs.edit().remove(KEY_ACTIVE_CALL_ID).remove(KEY_ACTIVE_CALL_NOTIF_ID).apply();
            return true;
        }
        if (!targetCallId.isEmpty() && manager != null) {
            manager.cancel(("call:" + targetCallId).hashCode());
        }
        return false;
    }

    static void showMissedCallNotification(
        Context context,
        String callerName,
        String callType,
        String conversationId
    ) {
        if (!hasPermission(context)) return;
        createChannel(context);
        NotificationManager manager = context.getSystemService(NotificationManager.class);
        if (manager == null) return;

        String cleanName =
            callerName != null && !callerName.trim().isEmpty() ? callerName.trim() : "Caller";
        boolean isVideo = "video".equalsIgnoreCase(callType);
        String cleanConvId = conversationId != null ? conversationId.trim() : "";
        int notifId =
            !cleanConvId.isEmpty()
                ? ("missed:" + cleanConvId).hashCode()
                : (int) (System.currentTimeMillis() & 0x7fffffff);

        Intent tapIntent = new Intent(context, MainActivity.class);
        tapIntent.addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        if (!cleanConvId.isEmpty()) {
            tapIntent.putExtra(EXTRA_CONVERSATION_ID, cleanConvId);
        }
        PendingIntent contentPending = PendingIntent.getActivity(
            context,
            notifId,
            tapIntent,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );

        NotificationCompat.Builder builder = new NotificationCompat.Builder(
            context,
            NOTIFICATION_CHANNEL_ID
        )
            .setSmallIcon(R.drawable.ic_stat_chatsphere)
            .setColor(0xFF9102E0)
            .setContentTitle(isVideo ? "Missed video call" : "Missed voice call")
            .setContentText(cleanName + " called you")
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setCategory(NotificationCompat.CATEGORY_MISSED_CALL)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setAutoCancel(true)
            .setContentIntent(contentPending);

        manager.notify(notifId, builder.build());
    }

    static void clearConversation(Context context, String conversationId) {
        if (conversationId == null || conversationId.trim().isEmpty()) return;
        String cleanConvId = conversationId.trim();
        NotificationManager manager = context.getSystemService(NotificationManager.class);
        if (manager != null) {
            manager.cancel(cleanConvId.hashCode());
        }
        synchronized (STACK_LOCK) {
            context
                .getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
                .edit()
                .remove(KEY_LINES_PREFIX + cleanConvId)
                .remove(KEY_COUNT_PREFIX + cleanConvId)
                .apply();
        }
    }

    static boolean postJsonBlocking(String urlString, JSONObject payload) {
        if (urlString == null || !urlString.startsWith("https://") || payload == null) {
            return false;
        }
        HttpURLConnection conn = null;
        try {
            URL url = new URL(urlString);
            if (!"https".equalsIgnoreCase(url.getProtocol())) return false;
            conn = (HttpURLConnection) url.openConnection();
            conn.setRequestMethod("POST");
            conn.setConnectTimeout(6000);
            conn.setReadTimeout(6000);
            conn.setDoOutput(true);
            conn.setRequestProperty("Content-Type", "application/json; charset=UTF-8");

            byte[] bytes = payload.toString().getBytes(StandardCharsets.UTF_8);
            conn.setFixedLengthStreamingMode(bytes.length);
            try (OutputStream out = conn.getOutputStream()) {
                out.write(bytes);
            }
            int code = conn.getResponseCode();
            return code >= 200 && code < 300;
        } catch (Exception ignored) {
            return false;
        } finally {
            if (conn != null) conn.disconnect();
        }
    }

    private static JSONArray parseJsonArray(String raw) {
        try {
            return new JSONArray(raw != null ? raw : "[]");
        } catch (Exception ignored) {
            return new JSONArray();
        }
    }

    private static boolean arrayContains(JSONArray arr, String target) {
        for (int i = 0; i < arr.length(); i++) {
            if (target.equals(arr.optString(i, ""))) return true;
        }
        return false;
    }

    private static JSONArray tailJsonArray(JSONArray arr, int limit) {
        if (arr.length() <= limit) return arr;
        JSONArray trimmed = new JSONArray();
        for (int i = arr.length() - limit; i < arr.length(); i++) {
            trimmed.put(arr.optString(i, ""));
        }
        return trimmed;
    }
}
