import { initializeApp } from "firebase/app";
import { getAnalytics, isSupported } from "firebase/analytics";
import { getAuth } from "firebase/auth";
import { getFirestore } from "firebase/firestore";

const firebaseConfig = {
    apiKey: "AIzaSyDJ281EeeBaZ6JW8vdzyb0bKOPNclHdAZg",
    authDomain: "gymplaner-e45e0.firebaseapp.com",
    projectId: "gymplaner-e45e0",
    storageBucket: "gymplaner-e45e0.firebasestorage.app",
    messagingSenderId: "1038528393482",
    appId: "1:1038528393482:web:5a461cf3c7c4f00ada8af3",
    measurementId: "G-85040RZ4XX"
};

export const app = initializeApp(firebaseConfig);
export let analytics = null;
isSupported()
    .then((supported) => {
        if (supported) {
            analytics = getAnalytics(app);
        }
    })
    .catch(() => {});
export const auth = getAuth(app);
export const db = getFirestore(app);
