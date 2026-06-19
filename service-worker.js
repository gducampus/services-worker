// Nom du cache utilisé pour conserver les ressources de l'application.
// Incrémenter sa version permet de créer un nouveau cache après une mise à jour.
const CACHE_NAME = "pwa-background-sync-v1";

// Noms de la base IndexedDB et du magasin des messages en attente.
const DB_NAME = "messages-db";
const STORE_NAME = "messages";

// Ressources rendues disponibles hors ligne dès l'installation.
const FILES_TO_CACHE = [
    "./",
    "index.html",
    "style.css",
    "app.js",
    "manifest.json"
];

// Mise en cache des fichiers de l'application.
self.addEventListener("install", (event) => {
    // L'installation reste en attente jusqu'à la fin de la mise en cache.
    event.waitUntil(
        caches.open(CACHE_NAME)
            .then((cache) => cache.addAll(FILES_TO_CACHE))
    );
});

// Le service worker prend le contrôle des pages déjà ouvertes.
self.addEventListener("activate", (event) => {
    event.waitUntil(self.clients.claim());
});

// Affichage de l'application, même sans connexion.
self.addEventListener("fetch", (event) => {
    // Seules les requêtes GET peuvent être servies depuis le cache.
    if (event.request.method !== "GET") {
        return;
    }

    // Stratégie « réseau d'abord » : le cache est utilisé si le réseau échoue.
    event.respondWith(
        fetch(event.request)
            .catch(() => caches.match(event.request))
    );
});

// Réception du message envoyé par app.js.
self.addEventListener("message", (event) => {
    if (event.data.type === "AJOUTER_MESSAGE") {
        // Sauvegarde d'abord le message pour éviter de le perdre hors ligne.
        event.waitUntil(
            enregistrerMessage(event.data.message)
                .then(() => {
                    // Programme un nouvel essai automatique au retour du réseau.
                    if ("sync" in self.registration) {
                        return self.registration.sync.register("envoyer-messages");
                    }

                    // Tentative immédiate. En cas d'échec hors ligne,
                    // le message reste dans IndexedDB.
                    return envoyerMessages().catch(() => undefined);
                })
        );
    }

    if (event.data.type === "LANCER_SYNCHRONISATION") {
        // Autorise également un déclenchement manuel depuis l'application.
        event.waitUntil(envoyerMessages());
    }
});

// Background Sync : déclenché au retour de la connexion.
self.addEventListener("sync", (event) => {
    if (event.tag === "envoyer-messages") {
        event.waitUntil(envoyerMessages());
    }
});

// Ouvre IndexedDB et crée le magasin lors de la première utilisation.
function ouvrirBaseDeDonnees() {
    return new Promise((resolve, reject) => {
        const request = indexedDB.open(DB_NAME, 1);

        request.onupgradeneeded = () => {
            // L'identifiant du message sert de clé unique.
            request.result.createObjectStore(STORE_NAME, {
                keyPath: "id"
            });
        };

        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
    });
}

// Ajoute ou remplace un message dans la file d'attente locale.
async function enregistrerMessage(message) {
    const database = await ouvrirBaseDeDonnees();

    return new Promise((resolve, reject) => {
        const transaction =
            database.transaction(STORE_NAME, "readwrite");

        transaction.objectStore(STORE_NAME).put(message);
        transaction.oncomplete = resolve;
        transaction.onerror = () => reject(transaction.error);
    });
}

// Récupère tous les messages qui attendent encore leur envoi.
async function recupererMessages() {
    const database = await ouvrirBaseDeDonnees();

    return new Promise((resolve, reject) => {
        const request =
            database.transaction(STORE_NAME)
                .objectStore(STORE_NAME)
                .getAll();

        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
    });
}

// Supprime un message de la file d'attente après son envoi.
async function supprimerMessage(id) {
    const database = await ouvrirBaseDeDonnees();

    return new Promise((resolve, reject) => {
        const transaction =
            database.transaction(STORE_NAME, "readwrite");

        transaction.objectStore(STORE_NAME).delete(id);
        transaction.oncomplete = resolve;
        transaction.onerror = () => reject(transaction.error);
    });
}

// Envoie les messages en attente un par un vers l'API.
async function envoyerMessages() {
    const messages = await recupererMessages();
    let nombreMessagesEnvoyes = 0;

    for (const message of messages) {
        // API publique utilisée uniquement pour cette démonstration.
        const response = await fetch(
            "https://jsonplaceholder.typicode.com/posts",
            {
                method: "POST",
                headers: {
                    "Content-Type": "application/json"
                },
                body: JSON.stringify(message)
            }
        );

        if (!response.ok) {
            // L'erreur conserve le message afin de permettre un nouvel essai.
            throw new Error("Le message n'a pas pu être envoyé.");
        }

        // Le message local n'est supprimé qu'après confirmation de l'API.
        await supprimerMessage(message.id);
        nombreMessagesEnvoyes++;
    }

    // Informe toutes les pages contrôlées du nombre de messages envoyés.
    const clients = await self.clients.matchAll();

    clients.forEach((client) => {
        client.postMessage({
            type: "SYNCHRONISATION_TERMINEE",
            nombre: nombreMessagesEnvoyes
        });
    });
}
