package app.chatsphere.mobile;

import android.content.Intent;
import androidx.annotation.NonNull;
import com.google.firebase.messaging.FirebaseMessagingService;
import com.google.firebase.messaging.RemoteMessage;
import java.util.Map;
import org.json.JSONArray;
import org.json.JSONObject;

public class ChatSphereMessagingService extends FirebaseMessagingService {
    @Override
    public void onNewToken(@NonNull String token) {
        super.onNewToken(token);
        ChatSphereNotificationHelper.saveFcmToken(this, token);
        Intent intent = new Intent(ChatSphereNotificationHelper.ACTION_FCM_TOKEN);
        intent.setPackage(getPackageName());
        intent.putExtra(ChatSphereNotificationHelper.EXTRA_FCM_TOKEN, token);
        sendBroadcast(intent);
    }

    @Override
    public void onMessageReceived(@NonNull RemoteMessage remoteMessage) {
        Map<String, String> data = remoteMessage.getData();
        if (data.isEmpty()) return;

        String title = data.get("title");
        String baseTitle = data.get("baseTitle");
        String lineText = data.get("lineText");
        String body = data.get("body");
        String conversationId = data.get("conversationId");
        String messageId = data.get("messageId");
        String recipientId = data.get("recipientId");
        String ackToken = data.get("ackToken");
        String readToken = data.get("readToken");
        String baseOrigin = data.get("baseOrigin");
        if (baseOrigin == null || !baseOrigin.startsWith("https://")) {
            baseOrigin = ChatSphereNotificationHelper.getSavedOrigin(this);
        } else {
            ChatSphereNotificationHelper.saveOrigin(this, baseOrigin);
        }

        ChatSphereNotificationHelper.showStackedNotification(
            this,
            title,
            baseTitle,
            lineText,
            body,
            conversationId,
            messageId,
            recipientId,
            readToken,
            baseOrigin
        );

        // Fire DELIVERED receipt synchronously on FCM worker thread while Doze wake lock is active
        if (
            messageId != null &&
            !messageId.isEmpty() &&
            recipientId != null &&
            !recipientId.isEmpty() &&
            ackToken != null &&
            !ackToken.isEmpty()
        ) {
            try {
                JSONObject ackBody = new JSONObject();
                ackBody.put("messageIds", new JSONArray().put(messageId));
                ackBody.put("recipientId", recipientId);
                ackBody.put("ackToken", ackToken);
                ChatSphereNotificationHelper.postJsonBlocking(
                    baseOrigin + "/api/messages/delivered",
                    ackBody
                );
            } catch (Exception ignored) {}
        }
    }
}
