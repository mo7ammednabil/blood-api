require("dotenv").config();

const admin = require("firebase-admin");
const express = require("express");

const app = express();
app.use(express.json());

// ===============================
// Firebase Init
// ===============================
admin.initializeApp({
  credential: admin.credential.cert({
    projectId: process.env.PROJECT_ID,
    clientEmail: process.env.CLIENT_EMAIL,
    privateKey: process.env.PRIVATE_KEY.replace(/\\n/g, "\n"),
  }),
});

const db = admin.firestore();

// ===============================
app.get("/", (req, res) => {
  res.send("🚀 Blood Bank API Running");
});

console.log("🔥 Server Started");

// ===============================
// FLAGS
// ===============================
let initRequests = false;
let initNotifications = false;

// ===============================
// 🧠 Blood Compatibility
// ===============================
function isBloodCompatible(donor, patient) {
  const d = (donor || "").trim().toUpperCase();
  const p = (patient || "").trim().toUpperCase();

  if (!d || !p) return false;
  if (d === p) return true;

  if (d === "O-") return true;
  if (d === "O+") return ["O+", "A+", "B+", "AB+"].includes(p);

  if (d === "A-") return ["A-", "A+", "AB-", "AB+"].includes(p);
  if (d === "A+") return ["A+", "AB+"].includes(p);

  if (d === "B-") return ["B-", "B+", "AB-", "AB+"].includes(p);
  if (d === "B+") return ["B+", "AB+"].includes(p);

  if (d === "AB-") return ["AB-", "AB+"].includes(p);
  if (d === "AB+") return p === "AB+";

  return false;
}

// ===============================
// 🩸 REQUESTS LISTENER
// ===============================
db.collection("requests").onSnapshot((snapshot) => {
  if (!initRequests) {
    initRequests = true;
    console.log("🔥 Requests listener initialized");
    return;
  }

  snapshot.docChanges().forEach(async (change) => {
    if (change.type !== "added") return;

    try {
      const request = change.doc.data();

      console.log("🩸 New Request:", request);

      const usersSnap = await db.collection("Users")
        .where("isAvailableForDonation", "==", true)
        .where("city", "==", request.city)
        .get();

      for (const userDoc of usersSnap.docs) {
        const user = userDoc.data();
        if (userDoc.id === request.createdBy) continue;
        if (!user.fcmToken) continue;

        if (!isBloodCompatible(user.bloodType, request.bloodType)) continue;

        // 💾 Save notification
        await db.collection("notification").add({
          userId: userDoc.id,
          type: "URGENT_REQUEST",
          title: "🩸 Blood Request",
          message: `Need ${request.bloodType} blood in ${request.city}`,
          relatedId: change.doc.id,
          fcmToken: user.fcmToken,
          sent: false,
          isRead: false,
          createdAt: Date.now(),
        });

        console.log("✅ Notification created for:", userDoc.id);
      }

    } catch (error) {
      console.error("🔥 REQUEST ERROR:", error);
    }
  });
});

// ===============================
// 📩 NOTIFICATION LISTENER (SEND FCM)
// ===============================
db.collection("notification").onSnapshot((snapshot) => {
  if (!initNotifications) {
    initNotifications = true;
    console.log("🔥 Notifications listener initialized");
    return;
  }

  snapshot.docChanges().forEach(async (change) => {
    if (change.type !== "added") return;

    try {
      const data = change.doc.data();

      // ✅ شرطك الأساسي
      if (!data.fcmToken || data.sent === true) return;

      // 📤 Send FCM
      await admin.messaging().send({
        token: data.fcmToken,
        notification: {
          title: data.title || "Blood Bank",
          body: data.message || "",
        },
      });

      // ✅ mark as sent
      await change.doc.ref.update({
        sent: true,
      });

      console.log("📤 FCM sent to:", data.userId || "unknown");

    } catch (error) {
      console.error("🔥 FCM ERROR:", error);
    }
  });
});

// ===============================
const PORT = process.env.PORT || 3000;

app.listen(PORT, () => {
  console.log(`🚀 Server Running On Port ${PORT}`);
});