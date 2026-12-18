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

        String pushType = data.get("type");
        String title = data.get("title");
        String baseTitle = data.get("baseTitle");
        String lineText = data.get("lineText");
        String body = data.get("body");
        String conversationId = data.get("conversationId");
        String messageId = data.get("messageId");
        String recipientId = data.get("recipientId");
        String ackToken = data.get("ackToken");
        String readToken = data.get("readToken");
        String replyToken = data.get("replyToken");
        String baseOrigin = data.get("baseOrigin");
        if (baseOrigin == null || !baseOrigin.startsWith("https://")) {
            baseOrigin = ChatSphereNotificationHelper.getSavedOrigin(this);
        } else {
            ChatSphereNotificationHelper.saveOrigin(this, baseOrigin);
        }

        boolean appInForeground = ChatSphereNotificationHelper.isAppInForeground();

        if ("incoming_call".equals(pushType)) {
            String callId = data.get("callId");
            String callerId = data.get("callerId");
            String callerName = data.get("callerName");
            String callerUsername = data.get("callerUsername");
            String callerImage = data.get("callerImage");
            String callType = data.get("callType");
            String callToken = data.get("callToken");

            if (appInForeground) {
                Intent callIntent = new Intent(ChatSphereNotificationHelper.ACTION_FCM_CALL);
                callIntent.setPackage(getPackageName());
                callIntent.putExtra(ChatSphereNotificationHelper.EXTRA_CALL_ID, callId != null ? callId : "");
                callIntent.putExtra(ChatSphereNotificationHelper.EXTRA_CALLER_ID, callerId != null ? callerId : "");
                callIntent.putExtra(ChatSphereNotificationHelper.EXTRA_CALLER_NAME, callerName != null ? callerName : "");
                callIntent.putExtra(ChatSphereNotificationHelper.EXTRA_CALLER_USERNAME, callerUsername != null ? callerUsername : "");
                callIntent.putExtra(ChatSphereNotificationHelper.EXTRA_CALLER_IMAGE, callerImage != null ? callerImage : "");
                callIntent.putExtra(ChatSphereNotificationHelper.EXTRA_CALL_TYPE, callType != null ? callType : "audio");
                callIntent.putExtra(ChatSphereNotificationHelper.EXTRA_CONVERSATION_ID, conversationId != null ? conversationId : "");
                sendBroadcast(callIntent);
            } else {
                ChatSphereNotificationHelper.showIncomingCallNotification(
                    this,
                    callId,
                    callerId,
                    callerName != null ? callerName : baseTitle,
                    callerUsername,
                    callerImage,
                    callType,
                    conversationId,
                    recipientId,
                    callToken,
                    baseOrigin
                );
            }
            return;
        }

        if ("call_ended".equals(pushType)) {
            String callId = data.get("callId");
            String reason = data.get("reason");
            boolean wasRinging = ChatSphereNotificationHelper.cancelIncomingCall(this, callId);
            if (appInForeground) {
                Intent endedIntent = new Intent(ChatSphereNotificationHelper.ACTION_FCM_CALL_ENDED);
                endedIntent.setPackage(getPackageName());
                if (callId != null) endedIntent.putExtra(ChatSphereNotificationHelper.EXTRA_CALL_ID, callId);
                if (reason != null) endedIntent.putExtra("reason", reason);
                sendBroadcast(endedIntent);
            } else if (wasRinging && "missed".equals(reason)) {
                ChatSphereNotificationHelper.showMissedCallNotification(
                    this,
                    data.get("callerName") != null ? data.get("callerName") : baseTitle,
                    data.get("callType"),
                    conversationId
                );
            }
            return;
        }
        if (appInForeground) {
            // App is open on screen: wake WebView to pull immediately without popping an OS notification banner
            Intent syncIntent = new Intent(ChatSphereNotificationHelper.ACTION_FCM_MESSAGE);
            syncIntent.setPackage(getPackageName());
            if (conversationId != null) {
                syncIntent.putExtra(ChatSphereNotificationHelper.EXTRA_CONVERSATION_ID, conversationId);
            }
            sendBroadcast(syncIntent);
        } else {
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
                replyToken,
                baseOrigin
            );
        }

        boolean viewingThisChat =
            appInForeground &&
            conversationId != null &&
            !conversationId.trim().isEmpty() &&
            conversationId.trim().equals(ChatSphereNotificationHelper.getActiveConversationId());

        // Fire DELIVERED receipt synchronously unless the user is actively viewing this exact chat (WebView marks SEEN)
        if (
            !viewingThisChat &&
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
