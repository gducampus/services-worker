const form = document.querySelector("#messageForm");
const messageInput = document.querySelector("#message");
const statusElement = document.querySelector("#status");

// Installation du Service Worker.
if ("serviceWorker" in navigator) {
    navigator.serviceWorker.register("service-worker.js")
        .then(() => {
            statusElement.textContent = "Service Worker installé.";
        })
        .catch((error) => {
            statusElement.textContent = "Erreur : " + error.message;
        });
}

form.addEventListener("submit", async (event) => {
    event.preventDefault();

    const message = messageInput.value.trim();

    if (!message) {
        return;
    }

    const registration = await navigator.serviceWorker.ready;
    const serviceWorker =
        navigator.serviceWorker.controller ||
        registration.active;

    // Transmission du message au Service Worker.
    serviceWorker.postMessage({
        type: "AJOUTER_MESSAGE",
        message: {
            id: Date.now(),
            contenu: message
        }
    });

    if (navigator.onLine) {
        statusElement.textContent = "Envoi du message en cours...";
    } else {
        statusElement.textContent =
            "Message enregistré. Il sera envoyé au retour de la connexion.";
    }

    form.reset();
});

// Affichage du résultat envoyé par le Service Worker.
navigator.serviceWorker.addEventListener("message", (event) => {
    if (event.data.type === "SYNCHRONISATION_TERMINEE") {
        statusElement.textContent =
            event.data.nombre + " message(s) envoyé(s).";
    }
});

// Solution de secours pour les navigateurs sans Background Sync.
window.addEventListener("online", async () => {
    statusElement.textContent = "Connexion retrouvée. Synchronisation...";

    const registration = await navigator.serviceWorker.ready;
    const serviceWorker =
        navigator.serviceWorker.controller ||
        registration.active;

    serviceWorker.postMessage({
        type: "LANCER_SYNCHRONISATION"
    });
});

window.addEventListener("offline", () => {
    statusElement.textContent = "Vous êtes hors connexion.";
});
