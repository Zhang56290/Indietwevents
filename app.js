const GOOGLE_SHEET_CSV_URL =
  'https://docs.google.com/spreadsheets/d/1uH5HslNsLbwxgvVOPNAWxW5mNW_-mDtTAC7LqTL0YSM/export?format=csv';
const FALLBACK_CSV_URL = './mock_shows.csv';

const WEEKDAYS = ['週日', '週一', '週二', '週三', '週四', '週五', '週六'];

const STATUS_STYLE_MAP = {
  未官宣: { className: 'status-badge--unannounced', isEnded: false },
  未开票: { className: 'status-badge--unopened', isEnded: false },
  未開票: { className: 'status-badge--unopened', isEnded: false },
  已开票: { className: 'status-badge--onsale', isEnded: false },
  已開票: { className: 'status-badge--onsale', isEnded: false },
  即將開演: { className: 'status-badge--onsale', isEnded: false },
  即将开演: { className: 'status-badge--onsale', isEnded: false },
  已结束: { className: 'status-badge--ended', isEnded: true },
  已結束: { className: 'status-badge--ended', isEnded: true },
};

const state = {
  shows: [],
  keyword: '',
  artist: '',
  city: '',
};

const elements = {
  sourceBadge: document.getElementById('data-source-badge'),
  refreshBtn: document.getElementById('refresh-btn'),
  searchInput: document.getElementById('search-input'),
  artistFilter: document.getElementById('artist-filter'),
  cityFilter: document.getElementById('city-filter'),
  resultCount: document.getElementById('result-count'),
  resetFiltersBtn: document.getElementById('reset-filters-btn'),
  showsContainer: document.getElementById('shows-container'),
  emptyState: document.getElementById('empty-state'),
};

/**
 * 解析 CSV 字串（支援 RFC 4180 引號包覆、引號內逗號、引號內換行與雙引號跳脫 ""）。
 * @param {string} rawText
 * @returns {string[][]}
 */
function parseCSVRows(rawText) {
  const text = rawText.replace(/^\uFEFF/, '');
  const rows = [];
  let currentRow = [];
  let currentField = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i += 1) {
    const char = text[i];
    const nextChar = text[i + 1];

    if (inQuotes) {
      if (char === '"') {
        if (nextChar === '"') {
          currentField += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        currentField += char;
      }
      continue;
    }

    if (char === '"') {
      inQuotes = true;
    } else if (char === ',') {
      currentRow.push(currentField);
      currentField = '';
    } else if (char === '\r' || char === '\n') {
      if (char === '\r' && nextChar === '\n') {
        i += 1;
      }
      currentRow.push(currentField);
      rows.push(currentRow);
      currentRow = [];
      currentField = '';
    } else {
      currentField += char;
    }
  }

  if (currentField.length > 0 || currentRow.length > 0) {
    currentRow.push(currentField);
    rows.push(currentRow);
  }

  return rows.filter((row) => row.some((cell) => cell.trim() !== ''));
}

/**
 * 將二維 CSV 陣列轉換為演出物件陣列。
 * @param {string} csvText
 * @returns {Array<Record<string, string>>}
 */
function parseShowsFromCSV(csvText) {
  const rows = parseCSVRows(csvText);
  if (rows.length < 2) {
    return [];
  }

  const headers = rows[0].map((header) => header.trim().toLowerCase());
  const hasExpectedColumns = headers.includes('artist') || headers.includes('date');
  if (!hasExpectedColumns) {
    return [];
  }

  const shows = [];
  for (let i = 1; i < rows.length; i += 1) {
    const row = rows[i];
    const record = {};
    headers.forEach((header, index) => {
      if (!header) return;
      record[header] = (row[index] ?? '').trim();
    });

    const hasContent =
      record.date || record.artist || record.tour_name || record.city || record.venue;
    if (hasContent) {
      shows.push({
        date: record.date || '',
        artist: record.artist || '',
        tour_name: record.tour_name || '',
        city: record.city || '',
        venue: record.venue || '',
        status: record.status || '',
        price: record.price || '',
        ticket_url: record.ticket_url || '',
      });
    }
  }

  return shows;
}

/**
 * 從指定 URL 讀取並解析 CSV，若失敗或無資料則拋出錯誤。
 * @param {string} url
 * @returns {Promise<Array<Record<string, string>>>}
 */
async function fetchShowsCSV(url) {
  const response = await fetch(url, { cache: 'no-store' });
  if (!response.ok) {
    throw new Error(`HTTP ${response.status}`);
  }

  const text = await response.text();
  const shows = parseShowsFromCSV(text);
  if (shows.length === 0) {
    throw new Error('CSV 資料為空或表頭格式不符');
  }

  return shows;
}

function updateSourceBadge(type, label) {
  elements.sourceBadge.className = `source-badge source-badge--${type}`;
  elements.sourceBadge.textContent = label;
}

function getWeekdayLabel(dateStr) {
  const match = /^(\d{4})[-./](\d{1,2})[-./](\d{1,2})$/.exec(dateStr.trim());
  if (!match) return '';

  const year = Number(match[1]);
  const month = Number(match[2]) - 1;
  const day = Number(match[3]);
  const date = new Date(year, month, day);
  if (
    date.getFullYear() !== year ||
    date.getMonth() !== month ||
    date.getDate() !== day
  ) {
    return '';
  }

  return WEEKDAYS[date.getDay()];
}

function getSafeExternalUrl(rawUrl) {
  const trimmed = (rawUrl || '').trim();
  if (!trimmed) return '';

  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.href;
    }
  } catch {
    return '';
  }

  return '';
}

function getStatusMeta(statusText) {
  const normalized = (statusText || '').trim();
  return (
    STATUS_STYLE_MAP[normalized] || {
      className: 'status-badge--default',
      isEnded: false,
    }
  );
}

function createSvgIcon(paths) {
  const svgNS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(svgNS, 'svg');
  svg.setAttribute('width', '15');
  svg.setAttribute('height', '15');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '2');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');

  paths.forEach(({ tag, attrs }) => {
    const el = document.createElementNS(svgNS, tag);
    Object.entries(attrs).forEach(([key, value]) => el.setAttribute(key, value));
    svg.appendChild(el);
  });

  return svg;
}

function createShowCard(show) {
  const statusMeta = getStatusMeta(show.status);
  const card = document.createElement('article');
  card.className = statusMeta.isEnded ? 'show-card show-card--ended' : 'show-card';

  // Top row: date + status badge
  const topRow = document.createElement('div');
  topRow.className = 'show-card__top';

  const dateWrap = document.createElement('div');
  dateWrap.className = 'show-date';
  const dateText = document.createElement('span');
  dateText.textContent = show.date || '日期待定';
  dateWrap.appendChild(dateText);

  const weekday = getWeekdayLabel(show.date);
  if (weekday) {
    const weekdaySpan = document.createElement('span');
    weekdaySpan.className = 'show-date__weekday';
    weekdaySpan.textContent = weekday;
    dateWrap.appendChild(weekdaySpan);
  }
  topRow.appendChild(dateWrap);

  if (show.status) {
    const statusBadge = document.createElement('span');
    statusBadge.className = `status-badge ${statusMeta.className}`;
    statusBadge.textContent = show.status;
    topRow.appendChild(statusBadge);
  }

  // Body: artist, tour_name, city & venue
  const body = document.createElement('div');
  body.className = 'show-card__body';

  const artistEl = document.createElement('h2');
  artistEl.className = 'show-artist';
  artistEl.textContent = show.artist || '未命名音樂人';
  body.appendChild(artistEl);

  if (show.tour_name) {
    const tourEl = document.createElement('p');
    tourEl.className = 'show-tour';
    tourEl.textContent = show.tour_name;
    body.appendChild(tourEl);
  }

  const metaList = document.createElement('div');
  metaList.className = 'show-meta-list';

  const locationRow = document.createElement('div');
  locationRow.className = 'show-meta-item';
  locationRow.appendChild(
    createSvgIcon([
      {
        tag: 'path',
        attrs: { d: 'M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z' },
      },
      { tag: 'circle', attrs: { cx: '12', cy: '10', r: '3' } },
    ])
  );

  if (show.city) {
    const cityPill = document.createElement('span');
    cityPill.className = 'city-pill';
    cityPill.textContent = show.city;
    locationRow.appendChild(cityPill);
  }

  const venueSpan = document.createElement('span');
  venueSpan.textContent = show.venue || '場地待定';
  locationRow.appendChild(venueSpan);
  metaList.appendChild(locationRow);

  body.appendChild(metaList);

  // Footer: price + optional ticket button
  const footer = document.createElement('div');
  footer.className = 'show-card__footer';

  const priceWrap = document.createElement('div');
  priceWrap.className = 'show-price';

  const priceLabel = document.createElement('span');
  priceLabel.className = 'show-price__label';
  priceLabel.textContent = '票價';

  const priceValue = document.createElement('span');
  if (show.price) {
    priceValue.className = 'show-price__value';
    priceValue.textContent = show.price;
  } else {
    priceValue.className = 'show-price__value show-price__value--empty';
    priceValue.textContent = '待定';
  }

  priceWrap.append(priceLabel, priceValue);
  footer.appendChild(priceWrap);

  const safeUrl = getSafeExternalUrl(show.ticket_url);
  if (safeUrl) {
    const ticketLink = document.createElement('a');
    ticketLink.className = 'ticket-btn';
    ticketLink.href = safeUrl;
    ticketLink.target = '_blank';
    ticketLink.rel = 'noopener noreferrer';
    ticketLink.textContent = '購票 / 詳情 ↗';
    footer.appendChild(ticketLink);
  }

  card.append(topRow, body, footer);
  return card;
}

function populateSelectOptions(selectEl, values, defaultLabel) {
  const previousValue = selectEl.value;
  selectEl.replaceChildren();

  const defaultOption = document.createElement('option');
  defaultOption.value = '';
  defaultOption.textContent = defaultLabel;
  selectEl.appendChild(defaultOption);

  values.forEach((value) => {
    const option = document.createElement('option');
    option.value = value;
    option.textContent = value;
    selectEl.appendChild(option);
  });

  if (values.includes(previousValue)) {
    selectEl.value = previousValue;
  } else {
    selectEl.value = '';
  }
}

function updateFilterDropdowns() {
  const uniqueArtists = Array.from(
    new Set(state.shows.map((s) => s.artist).filter(Boolean))
  ).sort((a, b) => a.localeCompare(b, 'zh-Hant'));

  const uniqueCities = Array.from(
    new Set(state.shows.map((s) => s.city).filter(Boolean))
  ).sort((a, b) => a.localeCompare(b, 'zh-Hant'));

  populateSelectOptions(elements.artistFilter, uniqueArtists, '全部樂團 / 音樂人');
  populateSelectOptions(elements.cityFilter, uniqueCities, '全部城市');

  state.artist = elements.artistFilter.value;
  state.city = elements.cityFilter.value;
}

function getFilteredShows() {
  const keyword = state.keyword.trim().toLowerCase();

  return state.shows.filter((show) => {
    if (state.artist && show.artist !== state.artist) {
      return false;
    }
    if (state.city && show.city !== state.city) {
      return false;
    }
    if (keyword) {
      const searchable = `${show.artist} ${show.tour_name} ${show.venue}`.toLowerCase();
      if (!searchable.includes(keyword)) {
        return false;
      }
    }
    return true;
  });
}

function renderShows() {
  const filtered = getFilteredShows();
  const hasActiveFilter = Boolean(state.keyword.trim() || state.artist || state.city);

  elements.resultCount.textContent = hasActiveFilter
    ? `篩選結果：共 ${filtered.length} 場（總計 ${state.shows.length} 場）`
    : `共 ${filtered.length} 場演出`;
  elements.resetFiltersBtn.hidden = !hasActiveFilter;

  elements.showsContainer.replaceChildren();

  if (filtered.length === 0) {
    elements.emptyState.hidden = false;
    return;
  }

  elements.emptyState.hidden = true;
  const fragment = document.createDocumentFragment();
  filtered.forEach((show) => {
    fragment.appendChild(createShowCard(show));
  });
  elements.showsContainer.appendChild(fragment);
}

async function loadShows() {
  elements.refreshBtn.disabled = true;
  updateSourceBadge('loading', '載入資料中…');

  try {
    const liveShows = await fetchShowsCSV(GOOGLE_SHEET_CSV_URL);
    state.shows = liveShows;
    updateSourceBadge('live', '已連線 Google Sheets 即時資料');
  } catch (liveError) {
    console.warn('無法載入線上 Google Sheets CSV，切換至本地備用檔案：', liveError);
    try {
      const fallbackShows = await fetchShowsCSV(FALLBACK_CSV_URL);
      state.shows = fallbackShows;
      updateSourceBadge('fallback', '使用本地備用資料（mock_shows.csv）');
    } catch (fallbackError) {
      console.error('本地備用資料載入失敗：', fallbackError);
      state.shows = [];
      updateSourceBadge('error', '資料載入失敗');
      elements.resultCount.textContent = '無法讀取演出資料';
      elements.showsContainer.replaceChildren();
      elements.emptyState.hidden = false;
      elements.refreshBtn.disabled = false;
      return;
    }
  }

  updateFilterDropdowns();
  renderShows();
  elements.refreshBtn.disabled = false;
}

function bindEvents() {
  elements.searchInput.addEventListener('input', (event) => {
    state.keyword = event.target.value;
    renderShows();
  });

  elements.artistFilter.addEventListener('change', (event) => {
    state.artist = event.target.value;
    renderShows();
  });

  elements.cityFilter.addEventListener('change', (event) => {
    state.city = event.target.value;
    renderShows();
  });

  elements.resetFiltersBtn.addEventListener('click', () => {
    state.keyword = '';
    state.artist = '';
    state.city = '';
    elements.searchInput.value = '';
    elements.artistFilter.value = '';
    elements.cityFilter.value = '';
    renderShows();
  });

  elements.refreshBtn.addEventListener('click', () => {
    loadShows();
  });
}

bindEvents();
loadShows();
