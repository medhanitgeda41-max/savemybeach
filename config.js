// Save My Beach: settings the team edits. No build step: change and reload.
window.SMB_CONFIG = {
  // Teachable Machine export (TensorFlow.js): put model.json, metadata.json, weights.bin in /model
  modelUrl: './model/',
  // Below this confidence the app asks the user what it is instead of deciding alone.
  minConfidence: 0.6,
  // Online AI (Groq through our Cloudflare relay in tools/groq-relay). Leave '' to use only the on-phone model.
  cloudAIUrl: 'https://save-my-beach-ai.savemybeach-dhafra.workers.dev',
  cloudAITimeoutMs: 8000,
  // Optional: map your exact Teachable Machine class names to a kind.
  // Kinds: animal, oil, net (dangerous -> guard) | plastic (collect & earn) | clean, other (fine).
  // Names containing animal/turtle/bird, oil/tar, net, plastic/waste/trash, clean are mapped automatically.
  labelMap: {
    // 'trapped_animal': 'animal', 'oil_tar': 'oil', 'plastic_waste': 'plastic', 'clean_beach': 'clean', 'other': 'other'
  },

  escalateAfterMin: 5,     // no guard answer -> next guard + municipality
  groupRadiusM: 150,       // same kind within this distance and 60 min = one case
  collectWindowMin: 30,    // the bin must be reached within this time
  binRadiusM: 75,          // after photo must be this close to a registered bin (when one is within 2 km)
  dailyTrashPointLimit: 60,
  points: { small: 5, medium: 15, bag: 30, dangerSolved: 50 },
  rewardCost: 100,

  // Invite codes for guards (code -> zone). Change these before testing with real people.
  guardInvites: { 'MIRFA-GUARD-01': 'Mirfa beach', 'RUWAIS-GUARD-01': 'Ruwais beach' },
  adminPin: '2468',

  // Optional contacts. Leave empty to hide the buttons.
  municipalityWhatsApp: '',   // international format without +, e.g. '9715XXXXXXXX'
  emergencyPhone: '',

  // Approximate map centre (Al Dhafra coast). Bins are added on the beach by guards ("Add a bin at my location").
  mapCenter: [24.10, 53.45],
  mapZoom: 9,
  bins: [ /* { id: 'b1', name: 'Main gate bin', lat: 0, lng: 0 } */ ],

  partners: [
    { name: 'Partner café (example)', offer: '10% off' },
    { name: 'Partner restaurant (example)', offer: '10% off' }
  ],

  // Fill this to connect phones together (Firebase console -> Project settings -> Web app).
  // Empty = demo mode: data stays on one phone (works across tabs, good for a solo demo).
  firebase: {
    apiKey: 'AIzaSyCZUQdNSVCGLEvByPb8SDTWeQftKVdt-z0',
    authDomain: 'save-my-beach.firebaseapp.com',
    projectId: 'save-my-beach',
    storageBucket: 'save-my-beach.firebasestorage.app',
    messagingSenderId: '241785337722',
    appId: '1:241785337722:web:8d2ef35401b4e7ed3588c3'
  }
};
