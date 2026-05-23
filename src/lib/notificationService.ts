/**
 * Frontend Notification Service client for FCM notifications.
 */

interface SendNotificationParams {
  targetEmpId: string;
  title: string;
  body: string;
  actionUrl?: string;
}

interface BroadcastParams {
  title: string;
  body: string;
  actionUrl?: string;
  senderEmpId?: string;
  role?: string;
}

export async function sendPushNotification({ targetEmpId, title, body, actionUrl }: SendNotificationParams) {
  try {
    if (!targetEmpId) {
      console.warn("[Notification Service] Missing targetEmpId - skipping sendPushNotification");
      return { success: false, error: "Missing targetEmpId" };
    }
    
    console.log(`[Notification Service] Dispatched push to employee: ${targetEmpId}`);
    const response = await fetch('/api/notifications/send', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        targetEmpId: String(targetEmpId),
        title,
        body,
        actionUrl
      })
    });
    
    if (!response.ok) {
      let parsedError = "خطأ غير معروف في خادم الإشعارات";
      try {
        const errJson = await response.json();
        parsedError = errJson.error || errJson.message || JSON.stringify(errJson);
      } catch (e) {
        try {
          parsedError = await response.text();
        } catch (textErr) {
          parsedError = response.statusText;
        }
      }
      return { success: false, error: parsedError };
    }
    
    return await response.json();
  } catch (error: any) {
    console.error("[Notification Service] Error sending notification:", error);
    return { success: false, error: error.message };
  }
}

export async function sendBroadcastNotification({ title, body, actionUrl, senderEmpId, role }: BroadcastParams) {
  try {
    console.log(`[Notification Service] Dispatched broadcast to 'all_employees' with role: ${role}`);
    const response = await fetch('/api/notifications/broadcast', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        title,
        body,
        actionUrl,
        senderEmpId,
        role
      })
    });
    
    if (!response.ok) {
      let parsedError = "خطأ غير معروف في خادم البث الإشعارى";
      try {
        const errJson = await response.json();
        parsedError = errJson.error || errJson.message || JSON.stringify(errJson);
      } catch (e) {
        try {
          parsedError = await response.text();
        } catch (textErr) {
          parsedError = response.statusText;
        }
      }
      return { success: false, error: parsedError };
    }
    
    return await response.json();
  } catch (error: any) {
    console.error("[Notification Service] Error sending broadcast:", error);
    return { success: false, error: error.message };
  }
}
