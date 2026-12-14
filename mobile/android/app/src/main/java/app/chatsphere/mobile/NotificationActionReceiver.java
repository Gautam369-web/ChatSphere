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
        if (intent == null || !ChatSphereNotificationHelper.ACTION_MARK_READ.equals(intent.getAction())) {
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
