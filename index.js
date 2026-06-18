require("dotenv").config();

const admin = require("firebase-admin");
const express = require("express");

const app = express();
app.use(express.json());

// ===============================
// Firebase Admin Init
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
// Health Check
// ===============================
app.get("/", (req, res) => {
  res.send("🚀 Blood Bank API Running");
});

// ===============================
// 🔔 BLOOD REQUEST LISTENER
// collection: notification
// ===============================
let initBlood = false;

db.collection("notification")
  .orderBy("createdAt", "desc")
  .limit(1)
  .onSnapshot((snapshot) => {
    if (!initBlood) {
      initBlood = true;
      console.log("✅ Blood Notification Listener Started");
      return;
    }

    snapshot.docChanges().forEach(async (change) => {
      if (change.type !== "added") return;

      try {
        const data = change.doc.data();

        const city = data.location;
        const bloodType = data.blood_type;

        console.log(`🩸 Request => ${bloodType} in ${city}`);

        const users = await db
          .collection("Users")
          .where("city", "==", city)
          .where("bloodType", "==", bloodType)
          .where("isAvailableForDonation", "==", true)
          .get();

        if (users.empty) {
          console.log("❌ No donors found");
          return;
        }

        const tokens = [];

        users.forEach((doc) => {
          const user = doc.data();
          if (user.fcmToken) tokens.push(user.fcmToken);
        });

        if (tokens.length === 0) {
          console.log("❌ No FCM tokens");
          return;
        }

        const response = await admin.messaging().sendEachForMulticast({
          notification: {
            title: data.title || "🩸 Blood Request",
            body: data.message || "",
          },
          tokens,
        });

        console.log("✅ Sent:", response.successCount);
        console.log("❌ Failed:", response.failureCount);
      } catch (err) {
        console.error("🔥 Blood Listener Error:", err);
      }
    });
  });

// ===============================
// 🔔 DONATION STATUS LISTENER
// collection: notification_status
// ===============================
let initStatus = false;

db.collection("notification_status")
  .orderBy("createdAt", "desc")
  .limit(1)
  .onSnapshot((snapshot) => {
    if (!initStatus) {
      initStatus = true;
      console.log("✅ Status Notification Listener Started");
      return;
    }

    snapshot.docChanges().forEach(async (change) => {
      if (change.type !== "added") return;

      try {
        const data = change.doc.data();

        const receiverId = data.receiverId;

        if (!receiverId) {
          console.log("❌ receiverId missing");
          return;
        }

        const userDoc = await db.collection("Users").doc(receiverId).get();

        if (!userDoc.exists) {
          console.log("❌ User not found");
          return;
        }

        const user = userDoc.data();

        if (!user.fcmToken) {
          console.log("❌ No FCM token");
          return;
        }

        const response = await admin.messaging().send({
          token: user.fcmToken,
          notification: {
            title: data.title || "Blood Bank",
            body: data.body || "",
          },
        });

        console.log("✅ Status notification sent");
        console.log(response);
      } catch (err) {
        console.error("🔥 Status Listener Error:", err);
      }
    });
  });

// ===============================
// 🚀 START SERVER
// ===============================
const PORT = process.env.PORT || 3000;

app.listen(PORT, () => {
  console.log(`🚀 Server Running On Port ${PORT}`);
});