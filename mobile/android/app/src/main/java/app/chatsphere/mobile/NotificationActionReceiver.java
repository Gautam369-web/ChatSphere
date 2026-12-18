package app.chatsphere.mobile;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import org.json.JSONObject;

public class NotificationActionReceiver extends BroadcastReceiver {
    private static final ExecutorService ACTION_EXECUTOR = Executors.newSingleThreadExecutor();

    @Override
    public void onReceive(Context context, Intent intent) {
        if (intent == null) return;
        String action = intent.getAction();

        if (ChatSphereNotificationHelper.ACTION_DECLINE_CALL.equals(action)) {
            String callId = intent.getStringExtra(ChatSphereNotificationHelper.EXTRA_CALL_ID);
            String callerId = intent.getStringExtra(ChatSphereNotificationHelper.EXTRA_CALLER_ID);
            String recipientId = intent.getStringExtra(ChatSphereNotificationHelper.EXTRA_RECIPIENT_ID);
            String conversationId = intent.getStringExtra(ChatSphereNotificationHelper.EXTRA_CONVERSATION_ID);
            String callToken = intent.getStringExtra(ChatSphereNotificationHelper.EXTRA_CALL_TOKEN);
            String baseOrigin = intent.getStringExtra(ChatSphereNotificationHelper.EXTRA_BASE_ORIGIN);
            if (baseOrigin == null || !baseOrigin.startsWith("https://")) {
                baseOrigin = ChatSphereNotificationHelper.getSavedOrigin(context);
            }

            ChatSphereNotificationHelper.cancelIncomingCall(context, callId);

            if (
                callId == null ||
                callId.trim().isEmpty() ||
                callerId == null ||
                callerId.trim().isEmpty() ||
                recipientId == null ||
                recipientId.trim().isEmpty()
            ) {
                return;
            }

            final PendingResult pendingResult = goAsync();
            final String targetUrl = baseOrigin + "/api/calls/signal";
            ACTION_EXECUTOR.execute(() -> {
                try {
                    JSONObject payload = new JSONObject();
                    payload.put("action", "decline");
                    payload.put("callId", callId.trim());
                    payload.put("callerId", callerId.trim());
                    payload.put("recipientId", recipientId.trim());
                    payload.put("conversationId", conversationId != null ? conversationId.trim() : "");
                    if (callToken != null && !callToken.isEmpty()) {
                        payload.put("callToken", callToken);
                    }
                    ChatSphereNotificationHelper.postJsonBlocking(targetUrl, payload);
                } catch (Exception ignored) {
                } finally {
                    pendingResult.finish();
                }
            });
            return;
        }

        if (!ChatSphereNotificationHelper.ACTION_MARK_READ.equals(action)) {
            return;
        }

        String conversationId = intent.getStringExtra(ChatSphereNotificationHelper.EXTRA_CONVERSATION_ID);
        if (conversationId == null || conversationId.trim().isEmpty()) return;

        ChatSphereNotificationHelper.clearConversation(context, conversationId);

        String recipientId = intent.getStringExtra(ChatSphereNotificationHelper.EXTRA_RECIPIENT_ID);
        String readToken = intent.getStringExtra(ChatSphereNotificationHelper.EXTRA_READ_TOKEN);
        String baseOrigin = intent.getStringExtra(ChatSphereNotificationHelper.EXTRA_BASE_ORIGIN);
        if (baseOrigin == null || !baseOrigin.startsWith("https://")) {
            baseOrigin = ChatSphereNotificationHelper.getSavedOrigin(context);
        }

        if (
            recipientId == null ||
            recipientId.isEmpty() ||
            readToken == null ||
            readToken.isEmpty()
        ) {
            return;
        }

        final PendingResult pendingResult = goAsync();
        final String targetUrl =
            baseOrigin + "/api/conversations/" + Uri.encode(conversationId.trim()) + "/read";

        ACTION_EXECUTOR.execute(() -> {
            try {
                JSONObject payload = new JSONObject();
                payload.put("recipientId", recipientId);
                payload.put("readToken", readToken);
                ChatSphereNotificationHelper.postJsonBlocking(targetUrl, payload);
            } catch (Exception ignored) {
            } finally {
                pendingResult.finish();
            }
        });
    }
}
