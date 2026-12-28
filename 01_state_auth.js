/**
 * ============================================================================
 * MODUL 1: STATE, API BRIDGE & AUTHENTICATION (01_state_auth.js)
 * LOG DISPENSE MANAGEMENT SYSTEM v3.5 ENTERPRISE
 * PT.KTC Coal Mining & Energy
 * Architect & Lead Engineer: Adi Pranata
 * ============================================================================
 */

// ==========================================
// 1. GLOBAL CONFIGURATION & STATE
// ==========================================
const GAS_API_URL = "https://log-system.adie-p-bjm.workers.dev/";

let currentUser = null;
let currentFullName = "";
let currentRole = "ADMIN";
let currentSite = "TTLP";
let sessionToken = null;

let liveItems = [];
let liveSuppliers = [];
let liveUnits = [];
let liveStorages = [];
let currentAvailableStock = 0;
let balancePreviewData = [];
let isPeriodLocked = false;
let activeCutoffDate = "";

let rawRecentOutData = [];
let rawRecentInData = [];
let rawRecentMutasiData = [];
let rawRecentReturnData = [];
let modalCallback = null;

let serviceCart = [];
let transferCart = [];
let vendorInCart = [];
let pendingInboundGrouped = {};
let pendingInboundListRaw = [];

// Combobox States (Keyboard Navigation)
let currentFilteredUnits = [];
let activeUnitIndex = -1;
let currentFilteredParts = [];
let activePartIndex = -1;
let currentFilteredInParts = [];
let activePartInIndex = -1;
let currentFilteredTrfParts = [];
let activeTrfPartIndex = -1;
let currentFilteredSuppliers = [];
let activeSupplierIndex = -1;

// Combobox States - Tab Return
let currentFilteredRetUnits = [];
let activeRetUnitIndex = -1;
let currentFilteredRetSuppliers = [];
let activeRetSupplierIndex = -1;
let currentFilteredRetParts = [];
let activeRetPartIndex = -1;

let selectedUnitLastHM = 0;
let selectedUnitLastHMDate = '';
let pendingHMConfirmMsg = '';
let confirmModalCallback = null;
let isHMValid = true;
let activeExportType = 'OUT';

// Hybrid Adjust Modal State
let currentHybridAllocations = [];
let currentHybridItemMeta = null;

// ==========================================
// 1B. HTML ESCAPE HELPER (ANTI-XSS)
// ==========================================
function escapeHtml(val) {
  if (val === null || val === undefined) return '';
  return String(val)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

// ==========================================
// 2. BACKEND API CALL BRIDGE
// ==========================================
async function callBackend(action, payload = {}) {
  if (!navigator.onLine) {
    return {
      success: false,
      isNetworkError: true,
      message: "Device is offline (Pit Blank Spot). No internet connection."
    };
  }
  try {
    if (sessionToken && !payload.token) {
      payload.token = sessionToken;
    }
    const bodyData = JSON.stringify({ action: action, payload: payload });
    const response = await fetch(GAS_API_URL, {
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: bodyData
    });
    if (!response.ok) throw new Error(`HTTP Error status: ${response.status}`);
    return await response.json();
  } catch (err) {
    console.error("Central Database Communication Failed:", err);
    return {
      success: false,
      isNetworkError: true,
      message: "Database Connection Timed Out: " + err.message
    };
  }
}

// ==========================================
// 2B. OFFLINE QUEUE & MASTER CACHE (PIT MODE)
// ==========================================
const OFFLINE_QUEUE_KEY = 'ktc_lds_offline_queue_v1';
let isSyncingOfflineQueue = false;

function getOfflineQueue() {
  try {
    const raw = localStorage.getItem(OFFLINE_QUEUE_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch (e) {
    return [];
  }
}

function saveOfflineQueue(queue) {
  localStorage.setItem(OFFLINE_QUEUE_KEY, JSON.stringify(queue || []));
  updateNetworkStatusUI();
}

function enqueueOfflineTransaction(action, payload, summary) {
  const queue = getOfflineQueue();
  queue.push({
    id: 'OFF-' + Date.now() + '-' + Math.floor(Math.random() * 1000),
    site: currentSite,
    action: action,
    payload: payload,
    summary: summary || action,
    createdAt: new Date().toISOString(),
    createdBy: currentUser || 'ADMIN',
    status: 'PENDING',
    lastError: ''
  });
  saveOfflineQueue(queue);
}

function updateNetworkStatusUI() {
  const dot = document.getElementById('dotNetworkStatus');
  const lbl = document.getElementById('lblNetworkStatus');
  const badge = document.getElementById('badgeOfflineCount');
  const isOnline = navigator.onLine;
  const queue = getOfflineQueue();

  if (dot) {
    dot.className = isOnline
      ? 'w-2 h-2 rounded-full bg-emerald-400 shrink-0'
      : 'w-2 h-2 rounded-full bg-rose-500 animate-pulse shrink-0';
  }
  if (lbl) {
    lbl.innerText = isOnline ? 'Online' : 'Offline (Pit)';
    lbl.className = isOnline ? 'hidden md:inline text-emerald-400' : 'hidden md:inline text-rose-400';
  }
  if (badge) {
    if (queue.length > 0) {
      badge.innerText = queue.length;
      badge.classList.remove('hidden');
    } else {
      badge.classList.add('hidden');
    }
  }
}

function openOfflineQueueModal() {
  renderOfflineQueueModal();
  document.getElementById('modalOfflineQueue')?.classList.remove('hidden');
}

function closeOfflineQueueModal() {
  document.getElementById('modalOfflineQueue')?.classList.add('hidden');
}

function renderOfflineQueueModal() {
  const listEl = document.getElementById('offlineQueueList');
  if (!listEl) return;
  const queue = getOfflineQueue();
  if (queue.length === 0) {
    listEl.innerHTML = '<p class="text-center text-slate-400 py-8 italic">No pending offline transactions. All drafts are synchronized.</p>';
    return;
  }

  listEl.innerHTML = queue.map((item, idx) => {
    const isErr = item.status === 'FAILED';
    const timeStr = String(item.createdAt || '').replace('T', ' ').substring(0, 19);
    return `
      <div class="p-3 rounded-2xl border ${isErr ? 'bg-rose-50/70 border-rose-200' : 'bg-slate-50 border-slate-200'} flex items-start justify-between gap-3">
        <div class="min-w-0">
          <div class="flex flex-wrap items-center gap-1.5 mb-1">
            <span class="px-2 py-0.5 rounded bg-slate-800 text-amber-400 font-mono font-bold text-[10px]">${escapeHtml(item.site)}</span>
            <span class="px-2 py-0.5 rounded ${isErr ? 'bg-rose-100 text-rose-700' : 'bg-amber-100 text-amber-800'} font-bold text-[10px]">${escapeHtml(item.action)}</span>
            <span class="text-[10px] text-slate-400 font-mono">${escapeHtml(timeStr)}</span>
          </div>
          <p class="font-bold text-slate-800 text-xs">${escapeHtml(item.summary)}</p>
          ${item.lastError ? `<p class="text-[10px] text-rose-600 font-semibold mt-1">Error: ${escapeHtml(item.lastError)}</p>` : ''}
        </div>
        <button type="button" onclick="removeOfflineQueueItem(${idx})" title="Remove from queue" class="text-rose-500 hover:text-rose-700 p-1 shrink-0">
          <i class="fa-solid fa-trash-can text-xs"></i>
        </button>
      </div>
    `;
  }).join('');
}

function removeOfflineQueueItem(idx) {
  const queue = getOfflineQueue();
  queue.splice(idx, 1);
  saveOfflineQueue(queue);
  renderOfflineQueueModal();
}

function clearOfflineQueue() {
  saveOfflineQueue([]);
  renderOfflineQueueModal();
}

async function syncOfflineQueue(showFeedback = true) {
  if (isSyncingOfflineQueue) return;
  const queue = getOfflineQueue();
  if (queue.length === 0) {
    if (showFeedback) showModalAlert("Offline Queue", "No pending offline transactions to synchronize.", true);
    return;
  }
  if (!navigator.onLine) {
    if (showFeedback) showModalAlert("Still Offline", "Internet connection is not available yet. Queue remains safely stored.");
    return;
  }

  isSyncingOfflineQueue = true;
  const btn = document.getElementById('btnSyncOfflineQueue');
  const origHtml = btn ? btn.innerHTML : '';
  if (btn) {
    btn.disabled = true;
    btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i><span>Syncing...</span>';
  }

  let syncedCount = 0;
  let failedCount = 0;
  const remaining = [];

  for (const item of queue) {
    const payloadToSend = Object.assign({}, item.payload);
    if (sessionToken) payloadToSend.token = sessionToken;

    const res = await callBackend(item.action, payloadToSend);
    if (res.success) {
      syncedCount++;
    } else {
      item.status = res.isNetworkError ? 'PENDING' : 'FAILED';
      item.lastError = res.message || 'Unknown error';
      remaining.push(item);
      failedCount++;
      if (res.isNetworkError) {
        // Stop early if connection drops again mid-sync
        const currentIdx = queue.indexOf(item);
        for (let j = currentIdx + 1; j < queue.length; j++) {
          remaining.push(queue[j]);
        }
        break;
      }
    }
  }

  saveOfflineQueue(remaining);
  renderOfflineQueueModal();
  isSyncingOfflineQueue = false;

  if (btn) {
    btn.disabled = false;
    btn.innerHTML = origHtml;
  }

  if (syncedCount > 0) {
    initAppDashboard();
  }

  if (showFeedback) {
    if (failedCount === 0) {
      closeOfflineQueueModal();
      showModalAlert("Sync Complete", `Successfully synchronized ${syncedCount} offline transaction(s) to the central database.`, true);
    } else {
      showModalAlert("Partial Sync", `Synced: ${syncedCount} | Remaining/Failed: ${failedCount}. Please check the queue details.`);
    }
  }
}

// ==========================================
// 3. AUTHENTICATION & SESSION MANAGEMENT
// ==========================================
async function submitLogin() {
  const u = document.getElementById('loginUsername').value.trim();
  const p = document.getElementById('loginPassword').value.trim();
  const btn = document.getElementById('btnLogin');

  if (!u || !p) {
    showModalAlert("Authentication Failed", "Please enter both User ID and Password.");
    return;
  }

  btn.disabled = true;
  btn.innerHTML = '<i class="fa-solid fa-circle-notch fa-spin"></i><span>Authenticating...</span>';

  const res = await callBackend('LOGIN', { username: u, password: p });
  btn.disabled = false;
  btn.innerHTML = '<i class="fa-solid fa-right-to-bracket"></i><span>Authenticate & Access</span>';

  if (res.success && res.user) {
    currentUser = res.user.username;
    currentFullName = res.user.fullName || res.user.username;
    currentRole = res.user.role || 'ADMIN';
    currentSite = (res.user.siteAccess && res.user.siteAccess !== 'ALL') ? res.user.siteAccess : 'TTLP';
    sessionToken = res.token || null;

    document.getElementById('lblUserFullName').innerText = currentFullName;
    document.getElementById('lblUserRoleSite').innerText = `${currentRole} • SITE ${currentSite}`;

    const isSuper = (currentRole === 'SUPERADMIN' && (!res.user.siteAccess || res.user.siteAccess === 'ALL'));
    const siteSelect = document.getElementById('appSiteSelect');
    const siteBadge = document.getElementById('appSiteAdminBadge');

    if (siteSelect) siteSelect.value = currentSite;

    if (isSuper) {
      if (siteSelect) { siteSelect.classList.remove('hidden'); siteSelect.disabled = false; }
      if (siteBadge) siteBadge.classList.add('hidden');
      document.getElementById('nav-report')?.classList.remove('hidden');
      document.getElementById('btnFinalLock')?.classList.remove('hidden');
      document.getElementById('superadminClosePeriodSection')?.classList.remove('hidden');
      document.getElementById('superadminBatchAction')?.classList.remove('hidden');
      document.getElementById('balanceKpiContainer')?.classList.remove('hidden');
      if (typeof initExecutiveReportTab === 'function') initExecutiveReportTab();
    } else {
      if (siteSelect) { siteSelect.classList.add('hidden'); siteSelect.disabled = true; }
      if (siteBadge) { siteBadge.classList.remove('hidden'); siteBadge.innerText = `SITE ${currentSite}`; }
      document.getElementById('nav-report')?.classList.add('hidden');
      document.getElementById('btnFinalLock')?.classList.add('hidden');
      document.getElementById('superadminClosePeriodSection')?.classList.add('hidden');
      document.getElementById('superadminBatchAction')?.classList.add('hidden');
      document.getElementById('balanceKpiContainer')?.classList.add('hidden');
    }

    filterToSiteOptions();

    document.getElementById('loginSection').classList.add('hidden');
    document.getElementById('mainAppSection').classList.remove('hidden');

    const todayStr = new Date().toISOString().split('T')[0];
    if (document.getElementById('outDate')) document.getElementById('outDate').value = todayStr;
    if (document.getElementById('inDate')) document.getElementById('inDate').value = todayStr;
    if (document.getElementById('trfDate')) document.getElementById('trfDate').value = todayStr;
    if (document.getElementById('retDate')) document.getElementById('retDate').value = todayStr;
    updateNextPeriodLabel();

    fetchInitialMasterData();
    initAppDashboard();
  } else {
    showModalAlert("Access Denied", res.message || "Invalid credentials or account suspended.");
  }
}

function toggleLoginPasswordVisibility() {
  const inp = document.getElementById('loginPassword');
  const icon = document.getElementById('iconToggleLoginPass');
  if (!inp) return;
  if (inp.type === 'password') {
    inp.type = 'text';
    if (icon) icon.className = 'fa-solid fa-eye-slash text-xs';
  } else {
    inp.type = 'password';
    if (icon) icon.className = 'fa-solid fa-eye text-xs';
  }
}

function handleLogout() {
  currentUser = null;
  currentFullName = "";
  currentRole = "ADMIN";
  currentSite = "TTLP";
  sessionToken = null;
  currentAvailableStock = 0;
  balancePreviewData = [];
  isPeriodLocked = false;
  activeCutoffDate = "";
  rawRecentOutData = [];
  rawRecentInData = [];
  rawRecentMutasiData = [];
  rawRecentReturnData = [];
  serviceCart = [];
  transferCart = [];
  vendorInCart = [];
  pendingInboundGrouped = {};
  pendingInboundListRaw = [];
  selectedUnitLastHM = 0;
  selectedUnitLastHMDate = '';
  pendingHMConfirmMsg = '';
  confirmModalCallback = null;
  isHMValid = true;
  if (typeof execReportData !== 'undefined') execReportData = null;

  applyCutoffDateGuards("");
  const tankCont = document.getElementById('tankCardsContainer');
  if (tankCont) tankCont.innerHTML = '';
  const balBody = document.getElementById('tableBalanceBody');
  if (balBody) balBody.innerHTML = '';
  const execCont = document.getElementById('execReportPaperContainer');
  if (execCont) execCont.innerHTML = '';
  document.getElementById('bannerInboundTransit')?.classList.add('hidden');

  document.getElementById('loginPassword').value = '';
  document.getElementById('mainAppSection').classList.add('hidden');
  document.getElementById('loginSection').classList.remove('hidden');
}

function switchSite(newSite) {
  if (currentRole !== 'SUPERADMIN') return;
  currentSite = newSite;
  activeCutoffDate = "";
  applyCutoffDateGuards("");
  document.getElementById('lblUserRoleSite').innerText = `${currentRole} • SITE ${currentSite}`;
  if (typeof execReportData !== 'undefined') execReportData = null;
  filterToSiteOptions();
  fetchInitialMasterData();
  initAppDashboard();
}

function applyCutoffDateGuards(cutoffIso) {
  activeCutoffDate = String(cutoffIso || "").trim();
  const badge = document.getElementById("badgeBaselineCutoff");
  const dateIds = ["outDate", "inDate", "trfDate", "retDate"];

  if (activeCutoffDate) {
    if (badge) {
      badge.innerText = `Baseline Cut-off: ${activeCutoffDate}`;
      badge.classList.remove("hidden");
    }
    dateIds.forEach(id => {
      const el = document.getElementById(id);
      if (el) el.min = activeCutoffDate;
    });
  } else {
    if (badge) badge.classList.add("hidden");
    dateIds.forEach(id => {
      const el = document.getElementById(id);
      if (el) el.removeAttribute("min");
    });
  }
}

function validateFrontendCutoffDate(tanggalStr) {
  const txDate = String(tanggalStr || "").trim().split("T")[0];
  if (activeCutoffDate && txDate && txDate < activeCutoffDate) {
    showModalAlert(
      "Transaction Rejected (Closed Period)",
      `Transaction date (${txDate}) is earlier than the active closing cut-off date (${activeCutoffDate}).\n\nEntries prior to the active opening balance cut-off are blocked to protect closed book balances.`
    );
    return false;
  }
  return true;
}

function filterToSiteOptions() {
  const selToSite = document.getElementById('trfToSite');
  if (!selToSite) return;
  const allSites = ['TTLP', 'TNPN'];
  selToSite.innerHTML = '<option value="">-- Select Destination Site --</option>';
  allSites.forEach(s => {
    if (s !== currentSite) {
      selToSite.innerHTML += `<option value="${s}">SITE ${s}</option>`;
    }
  });
  selToSite.innerHTML += '<option value="NON_SYSTEM">OTHER / NON-SYSTEM CONTRACTOR (Custom Entry)</option>';
  handleToSiteChange();
}

function handleToSiteChange() {
  const sel = document.getElementById('trfToSite');
  const val = sel ? sel.value : '';
  const pNon = document.getElementById('panelNonSystemSite');
  const btn = document.getElementById('lblBtnSubmitTrf');

  if (val === 'NON_SYSTEM') {
    if (pNon) pNon.classList.remove('hidden');
    if (btn) btn.innerText = "🚀 Final Dispatch to Non-System Contractor";
  } else {
    if (pNon) pNon.classList.add('hidden');
    if (btn) {
      const isInter = document.querySelector('input[name="trfTypeOption"]:checked')?.value === 'INTER_SITE';
      btn.innerText = isInter ? "🚀 Dispatch Inter-Site Shipment" : "⚡ Execute Internal Tank Transfer";
    }
  }
  generateAutoSJNumber();
}

function generateAutoSJNumber() {
  const isInter = document.querySelector('input[name="trfTypeOption"]:checked')?.value === 'INTER_SITE';
  const toSiteSelect = document.getElementById('trfToSite');
  const sjInput = document.getElementById('trfNoSJ');
  if (!isInter || !toSiteSelect || !sjInput) return;

  let toSite = toSiteSelect.value.trim();
  if (!toSite) {
    sjInput.value = '';
    sjInput.placeholder = "Select destination site first...";
    return;
  }

  if (toSite === 'NON_SYSTEM') {
    const customName = document.getElementById('trfNonSystemName')?.value.trim();
    toSite = customName ? customName.toUpperCase().replace(/[^A-Z0-9]/g, '').substring(0, 10) : 'EXT';
  }

  const tglVal = document.getElementById('trfDate')?.value || new Date().toISOString().split('T')[0];
  const dClean = tglVal.replace(/-/g, '');
  const originSite = String(currentSite || 'TTLP').trim().toUpperCase();
  const randomSuffix = Math.floor(1000 + Math.random() * 9000);
  sjInput.value = `SJ/${originSite}-${toSite}/${dClean}/${randomSuffix}`;
}

function initAppDashboard() {
  fetchExecutiveKPI();
  fetchRecentPartOut();
  fetchRecentPartIn();
  fetchRecentMutasi();
  fetchRecentReturns();
  fetchAllTankStocks();
  checkPendingInboundTransfers();
}

// ==========================================
// 4. EXECUTIVE KPI METRICS
// ==========================================
async function fetchExecutiveKPI() {
  const now = new Date();
  const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const currentMonth = monthNames[now.getMonth()];
  const currentYear = now.getFullYear();

  const res = await callBackend('GET_EXECUTIVE_KPI', {
    site: currentSite,
    month: currentMonth,
    year: currentYear
  });

  if (res.success && res.data) {
    const d = res.data;
    const volEl = document.getElementById('kpiDispenseVolume');
    const costEl = document.getElementById('kpiDispenseCost');
    const unitEl = document.getElementById('kpiTopUnitId');
    const unitVolEl = document.getElementById('kpiTopUnitVol');
    const monthEl = document.getElementById('kpiDispenseMonth');

    if (volEl) volEl.innerText = Math.round(Number(d.totalVolume || 0)).toLocaleString('en-US');
    if (costEl) costEl.innerText = Math.round(Number(d.totalCost || 0)).toLocaleString('en-US');
    if (unitEl) unitEl.innerText = d.topUnit && d.topUnit !== '-' ? d.topUnit : 'None Recorded';
    if (unitVolEl) unitVolEl.innerText = d.topVolume ? `${Math.round(d.topVolume).toLocaleString('en-US')} L` : '0 L';
    if (monthEl) monthEl.innerText = `Active Period: ${d.month} ${d.year}`;
  }
}

// ==========================================
// 5. TAB NAVIGATION CONTROLLER
// ==========================================
function switchTab(targetTabId) {
  document.querySelectorAll('.tab-pane').forEach(el => el.classList.add('hidden'));
  const targetPane = document.getElementById(targetTabId);
  if (targetPane) targetPane.classList.remove('hidden');

  document.querySelectorAll('.nav-btn').forEach(btn => {
    const keepHidden = (btn.id === 'nav-report' && currentRole !== 'SUPERADMIN') ? 'hidden ' : '';
    btn.className = `${keepHidden}nav-btn px-3.5 py-2 rounded-xl text-slate-400 hover:text-white hover:bg-slate-800/60 font-semibold flex items-center gap-2 transition-all whitespace-nowrap focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-400`;
    const icon = btn.querySelector('i');
    if (icon) icon.className = icon.className.replace('text-amber-600', '');
  });

  const navBtnMap = {
    'tab-monitoring': 'nav-monitoring',
    'tab-out': 'nav-out',
    'tab-in': 'nav-in',
    'tab-transfer': 'nav-transfer',
    'tab-return': 'nav-return',
    'tab-balance': 'nav-balance',
    'tab-report': 'nav-report'
  };

  const activeBtn = document.getElementById(navBtnMap[targetTabId]);
  if (activeBtn) {
    activeBtn.className = "nav-btn px-3.5 py-2 rounded-xl bg-white text-slate-900 shadow-sm border border-slate-200/20 font-black flex items-center gap-2 transition-all whitespace-nowrap focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-400";
    const icon = activeBtn.querySelector('i');
    if (icon) icon.classList.add('text-amber-600');
  }

  if (targetTabId === 'tab-in' || targetTabId === 'tab-monitoring') {
    checkPendingInboundTransfers(false);
  } else if (targetTabId === 'tab-transfer') {
    fetchRecentMutasi();
  } else if (targetTabId === 'tab-return') {
    fetchRecentReturns();
  } else if (targetTabId === 'tab-report') {
    if (typeof initExecutiveReportTab === 'function') initExecutiveReportTab();
  }
}

// ==========================================
// 6. MASTER DATA LOADER
// ==========================================
async function fetchInitialMasterData(forceRefresh = false) {
  const cacheKey = `ktc_lds_master_${currentSite}`;
  let dataObj = null;
  const res = await callBackend('GET_INITIAL_DATA', { site: currentSite, forceRefresh: forceRefresh });
  if (res.success && res.data) {
    dataObj = res.data;
    try {
      localStorage.setItem(cacheKey, JSON.stringify({ data: dataObj, savedAt: new Date().toISOString() }));
    } catch (e) {}
  } else {
    try {
      const cached = localStorage.getItem(cacheKey);
      if (cached) dataObj = JSON.parse(cached).data;
    } catch (e) {}
  }

  if (dataObj) {
    liveItems = dataObj.items || [];
    liveSuppliers = dataObj.suppliers || [];
    liveUnits = dataObj.units || [];
    liveStorages = dataObj.storages || [];

    populateSelect('outStorage', liveStorages, 'storageId', 'storageName');
    populateSelect('trfFromStorage', liveStorages, 'storageId', 'storageName');
    populateSelect('retStorage', liveStorages, 'storageId', 'storageName');
    populateSelect('balStorage', liveStorages, 'storageId', 'storageName', '-- All Storages & Lube Trucks --');
    populateSelect('storageFilterOut', liveStorages, 'storageId', 'storageName', 'All Storage & Dispenser');
    populateSelect('storageFilterIn', liveStorages, 'storageId', 'storageName', 'All Receiving Storages');

    if (typeof updateTransferTargetOptions === 'function') {
      updateTransferTargetOptions();
    }
    lockInStorageToWarehouse(liveStorages);

    renderUnitDropdownItems(liveUnits);
    renderPartDropdownItems(liveItems);
    renderPartInDropdownItems(liveItems);
    renderTrfPartDropdownItems(liveItems);
    renderSupplierDropdownItems(liveSuppliers);

    renderRetUnitDropdownItems(liveUnits);
    renderRetSupplierDropdownItems(liveSuppliers);
    renderRetPartDropdownItems(liveItems);

    if (rawRecentOutData.length > 0 && typeof filterRecentOutTable === 'function') {
      filterRecentOutTable();
    }
  }
}

function lockInStorageToWarehouse(storages) {
  const sel = document.getElementById('inStorage');
  if (!sel) return;
  sel.innerHTML = '';
  const targetSite = String(currentSite || 'TTLP').trim().toUpperCase();

  let warehouseTank = (storages || []).find(s => {
    const sSite = String(s.site || '').trim().toUpperCase();
    const type = String(s.type || '').toUpperCase();
    const name = String(s.storageName || s.storageId).toUpperCase();
    const isSiteMatch = (sSite === targetSite || sSite === 'ALL' || name.includes(targetSite));
    const isStoreType = type.includes('STORE') || type.includes('WAREHOUSE') || name.includes('STORE') || name.includes('GUDANG') || name.includes('MAIN');
    return isSiteMatch && isStoreType;
  });

  if (!warehouseTank) {
    warehouseTank = (storages || []).find(s => {
      const sSite = String(s.site || '').trim().toUpperCase();
      const type = String(s.type || '').toUpperCase();
      return (sSite === targetSite || sSite === 'ALL') && !type.includes('TRUCK');
    });
  }

  if (warehouseTank) {
    sel.innerHTML = `<option value="${warehouseTank.storageId}" selected>${warehouseTank.storageId} - ${warehouseTank.storageName}</option>`;
  } else {
    sel.innerHTML = `<option value="" selected>⚠️ Site ${targetSite} Store Tank Not Found in Master Repository</option>`;
  }
}

function populateSelect(elemId, dataList, valKey, labelKey, defaultFirstText = null) {
  const sel = document.getElementById(elemId);
  if (!sel) return;
  sel.innerHTML = defaultFirstText !== null ? `<option value="">${defaultFirstText}</option>` : `<option value="">-- Select --</option>`;
  dataList.forEach(item => {
    const val = item[valKey];
    const lbl = item[labelKey] || val;
    sel.innerHTML += `<option value="${val}">${val} - ${lbl}</option>`;
  });
}

// ==========================================
// 7. THEME MODE (LIGHT / DARK) & DOM INITIALIZATION
// ==========================================
function applyThemeMode(mode) {
  const isDark = (mode === 'dark');
  document.documentElement.classList.toggle('dark', isDark);
  const icon = document.getElementById('iconThemeToggle');
  if (icon) {
    icon.className = isDark ? 'fa-solid fa-sun text-sm text-amber-400' : 'fa-solid fa-moon text-sm';
  }
}

function initThemeMode() {
  const saved = localStorage.getItem('ktc_lds_theme') || 'light';
  applyThemeMode(saved);
}

function toggleThemeMode() {
  const isCurrentlyDark = document.documentElement.classList.contains('dark');
  const nextMode = isCurrentlyDark ? 'light' : 'dark';
  localStorage.setItem('ktc_lds_theme', nextMode);
  applyThemeMode(nextMode);
}

document.addEventListener('DOMContentLoaded', () => {
  initThemeMode();
  updateNetworkStatusUI();
  window.addEventListener('online', () => {
    updateNetworkStatusUI();
    if (currentUser && getOfflineQueue().length > 0) {
      syncOfflineQueue(false);
    }
  });
  window.addEventListener('offline', updateNetworkStatusUI);
  const currentYear = new Date().getFullYear();
  const balY = document.getElementById('balYear');
  if (balY) balY.value = currentYear;
  const expY = document.getElementById('exportYear');
  if (expY) expY.value = currentYear;

  const bM = document.getElementById('balMonth');
  if (bM) bM.addEventListener('change', updateNextPeriodLabel);
  if (balY) balY.addEventListener('input', updateNextPeriodLabel);
});
