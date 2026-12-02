/* Firebase Auth + Firestore adapter; stays local until configured. */
const firebaseConfig = window.gebtpFirebaseConfig || {};
if (firebaseConfig.apiKey && firebaseConfig.authDomain && firebaseConfig.projectId && firebaseConfig.appId) {
  const sdk = 'https://www.gstatic.com/firebasejs/13.4.0/';
  const [{ initializeApp }, { getAuth, onAuthStateChanged, signInWithEmailAndPassword,
    createUserWithEmailAndPassword, signOut, sendPasswordResetEmail },
    { getFirestore, doc, getDoc, setDoc, writeBatch, runTransaction, serverTimestamp }] = await Promise.all([
      import(sdk + 'firebase-app.js'), import(sdk + 'firebase-auth.js'), import(sdk + 'firebase-firestore.js')
    ]);

  const app = initializeApp(firebaseConfig);
  const auth = getAuth(app);
  const store = getFirestore(app);
  const bridge = window.gebtpApp;
  const oldLogin = window.login;
  const oldLogout = window.logout;
  const oldSave = window.save;
  document.getElementById('cloudSignup')?.classList.remove('hidden');
  document.getElementById('cloudPasswordReset')?.classList.remove('hidden');
  bridge.showAuth();

  let workspaceId = null;
  let revision = 0;
  let timer = null;
  let pending = false;
  let writing = false;
  let conflict = false;

  function status(message, isError = false) {
    let el = document.getElementById('cloudStatus');
    if (!el) {
      el = document.createElement('div'); el.id = 'cloudStatus'; el.className = 'notice';
      document.body.appendChild(el);
      Object.assign(el.style, { position: 'fixed', right: '14px', bottom: '82px', zIndex: '9999',
        maxWidth: 'min(460px,calc(100vw - 28px))', boxShadow: '0 8px 28px #10244522' });
    }
    el.textContent = message;
    el.style.background = isError ? '#fff1f1' : '#eff6ff';
    el.style.color = isError ? '#9b1c1c' : '#1e3a8a';
  }

  function cleanData(value) {
    const copy = JSON.parse(JSON.stringify(value));
    delete copy.credentials;
    return copy;
  }

  async function getWorkspace(user) {
    const userMapRef = doc(store, 'gebtp_user_workspaces', user.uid);
    const userMap = await getDoc(userMapRef);
    if (userMap.exists()) return userMap.data().workspaceId;

    // First account creates its private workspace and imports this browser's existing projects.
    const id = user.uid;
    const batch = writeBatch(store);
    batch.set(doc(store, 'gebtp_workspaces', id), { ownerUid: user.uid, name: 'Mon entreprise BTP', createdAt: serverTimestamp() });
    batch.set(doc(store, 'gebtp_workspaces', id, 'members', user.uid), { role: 'owner', createdAt: serverTimestamp() });
    batch.set(userMapRef, { workspaceId: id, role: 'owner', createdAt: serverTimestamp() });
    batch.set(doc(store, 'gebtp_workspaces', id, 'state', 'current'), {
      payload: cleanData(bridge.getData()), revision: 1, updatedAt: serverTimestamp()
    });
    await batch.commit();
    return id;
  }

  async function loadWorkspace(user) {
    workspaceId = await getWorkspace(user);
    const stateRef = doc(store, 'gebtp_workspaces', workspaceId, 'state', 'current');
    const state = await getDoc(stateRef);
    if (!state.exists()) throw new Error('Espace trouvé, mais ses données n’existent pas. Contactez le propriétaire.');
    const record = state.data();
    if (!record.payload || record.payload.version !== 1 || !Array.isArray(record.payload.projects))
      throw new Error('Les données cloud GEBTP ne sont pas dans un format reconnu.');
    revision = Number(record.revision) || 1;
    bridge.setData(record.payload);
  }

  async function writeCloudState() {
    if (!workspaceId || conflict) return;
    if (writing) { pending = true; return; }
    writing = true;
    try {
      do {
        pending = false;
        const expected = revision;
        const payload = cleanData(bridge.getData());
        const size = new TextEncoder().encode(JSON.stringify(payload)).length;
        if (size > 900000) throw new Error('Les données approchent la limite Firestore de 1 Mio. Exportez les anciens plans ou documents.');
        const ref = doc(store, 'gebtp_workspaces', workspaceId, 'state', 'current');
        const next = await runTransaction(store, async tx => {
          const snapshot = await tx.get(ref);
          const current = snapshot.exists() ? Number(snapshot.data().revision) : 0;
          if (current !== expected) throw new Error('GEBTP_REVISION_CONFLICT');
          const updated = current + 1;
          tx.set(ref, { payload, revision: updated, updatedAt: serverTimestamp() });
          return updated;
        });
        revision = next;
      } while (pending);
      status('Synchronisé avec Firebase.');
    } catch (error) {
      if (String(error.message || error).includes('GEBTP_REVISION_CONFLICT')) {
        conflict = true;
        status('Une autre session a modifié les données. Rechargez la page avant de continuer.', true);
      } else status('Synchronisation impossible : ' + (error.message || 'vérifiez la connexion.'), true);
    } finally { writing = false; }
  }

  async function activate(user) {
    if (!user) { bridge.showAuth(); return; }
    try {
      await loadWorkspace(user);
      sessionStorage.setItem(bridge.authKey, '1');
      bridge.hideAuth(); bridge.ensure(); bridge.render();
      status('Connecté à Firebase. Synchronisation cloud active.');
    } catch (error) { status('Chargement cloud impossible : ' + error.message, true); }
  }

  window.login = async function firebaseLogin() {
    const email = document.getElementById('loginUser').value.trim();
    const password = document.getElementById('loginPass').value;
    try { await signInWithEmailAndPassword(auth, email, password); }
    catch (error) { status('Connexion refusée : ' + error.message, true); }
  };

  window.registerCloudAccount = async function registerCloudAccount() {
    const email = document.getElementById('loginUser').value.trim();
    const password = document.getElementById('loginPass').value;
    if (!email || password.length < 8) return status('Saisissez un e-mail et un mot de passe de 8 caractères minimum.', true);
    try { await createUserWithEmailAndPassword(auth, email, password); }
    catch (error) { status('Création du compte refusée : ' + error.message, true); }
  };

  window.resetCloudPassword = async function resetCloudPassword() {
    const email = document.getElementById('loginUser').value.trim();
    if (!email) return status('Saisissez votre adresse e-mail avant de demander la réinitialisation.', true);
    try { await sendPasswordResetEmail(auth, email); status('E-mail de réinitialisation envoyé.'); }
    catch (error) { status('Envoi impossible : ' + error.message, true); }
  };

  window.logout = async function firebaseLogout() {
    await signOut(auth);
    sessionStorage.removeItem(bridge.authKey); workspaceId = null; revision = 0; conflict = false;
    // Do not let the next account on a shared device inherit this user's cached projects.
    bridge.setData({ version: 1, settings: {}, projects: [], active: null });
    oldLogout();
  };

  window.save = function firebaseSave() {
    oldSave();
    if (workspaceId && !conflict) { clearTimeout(timer); timer = setTimeout(writeCloudState, 650); }
  };

  onAuthStateChanged(auth, activate);
  window.gebtpLocalLogin = oldLogin;
}
