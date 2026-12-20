'use strict';

const NOMINATIM_URL = 'https://nominatim.openstreetmap.org/search';
const OVERPASS_URL = 'https://maps.vk.com/osm/tools/overpass/api/interpreter';
const OSRM_URL = 'https://router.project-osrm.org/route/v1/driving';
const ROUTE_COLORS = ['#245b48', '#d08050', '#756a9c'];
const form = document.querySelector('#trip-form');
const submitButton = form.querySelector('button[type="submit"]');
const statusBox = document.querySelector('#status');
const statusMessage = document.querySelector('#status-message');
const results = document.querySelector('#results');
const weekendMode = document.querySelector('#weekend-mode');
const weekendOption = document.querySelector('#weekend-option');
const flightMode = form.querySelector('input[name="travel-mode"][value="flight"]');
const travelModeInputs = [...form.querySelectorAll('input[name="travel-mode"]')];
const originField = document.querySelector('#origin-field');
const originInput = document.querySelector('#origin');
const stopField = document.querySelector('#stop-field');
const stopInput = document.querySelector('#stop');
const fields = document.querySelector('.fields');
const plannerTitle = document.querySelector('#planner-title');
let map;
let routeLayers = [];
let markerLayers = [];
let placeMarkers = new Map();
let selectedRoute = 0;
let placeCity = '';

function updateTravelMode() {
  const isFlight = flightMode.checked;
  const isWeekend = !isFlight && weekendMode.checked;
  originField.hidden = isFlight;
  originInput.disabled = isFlight;
  originInput.required = !isFlight;
  stopField.hidden = isFlight || isWeekend;
  stopInput.disabled = isFlight || isWeekend;
  stopInput.required = !isFlight && !isWeekend;
  weekendOption.hidden = isFlight;
  weekendMode.disabled = isFlight;
  fields.classList.toggle('weekend-mode', isWeekend);
  fields.classList.toggle('flight-mode', isFlight);
  plannerTitle.textContent = isFlight ? 'Quale città vuoi visitare?' : 'Dove vuoi andare?';
  document.querySelector('#destination-prompt').textContent = isFlight
    ? 'CITTÀ EUROPEA DA VISITARE'
    : 'DESTINAZIONE';
  document.querySelector('#destination').placeholder = isFlight
    ? 'Es. Parigi, Barcellona'
    : 'Es. Roma';
  document.querySelector('#submit-label').textContent = isFlight
    ? 'Scopri la città'
    : 'Trova il mio viaggio';
  document.querySelector('#form-hint').textContent = isFlight
    ? 'Inserisci solo la città da visitare. Esploriamo hotel, luoghi e ristoranti; i voli non vengono cercati.'
    : isWeekend
      ? 'Inserisci partenza e destinazione, senza tappe intermedie.'
      : 'Inserisci partenza e destinazione, con o senza una città di sosta.';
  document.querySelector('#mode-help').textContent = isWeekend
    ? 'Viaggio diretto: niente città di sosta, esplora la destinazione.'
    : 'Aggiungi una città intermedia da esplorare durante il viaggio.';
}

function handleTravelModeChange() {
  updateTravelMode();
  resetResults();
}

travelModeInputs.forEach(input => input.addEventListener('change', handleTravelModeChange));
weekendMode.addEventListener('change', handleTravelModeChange);
updateTravelMode();

function showStatus(message, isError) {
  statusBox.hidden = false;
  statusBox.classList.toggle('error', Boolean(isError));
  statusMessage.textContent = message;
}

function hideStatus() {
  statusBox.hidden = true;
  statusBox.classList.remove('error');
}

function sleep(ms) {
  return new Promise(resolve => window.setTimeout(resolve, ms));
}

async function fetchJson(url, options, label, timeoutMs = 20000) {
  let response;
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    response = await fetch(url, { ...options, signal: controller.signal });
  } catch (error) {
    if (controller.signal.aborted) {
      throw new Error(`${label} non ha risposto in tempo. La mappa resta disponibile; puoi riprovare tra poco.`);
    }
    if (window.location.protocol === 'file:') {
      throw new Error('Hai aperto il file direttamente. Avvia l’app da un indirizzo http:// o https:// per caricare mappa e dati.');
    }
    throw new Error(`Non riesco a raggiungere ${label}. Controlla la connessione e riprova.`);
  } finally {
    window.clearTimeout(timeout);
  }
  if (!response.ok) {
    if (response.status === 429) {
      throw new Error(`${label} sta ricevendo troppe richieste. Attendi un minuto e riprova.`);
    }
    throw new Error(`${label} ha risposto con un errore (${response.status}). Riprova più tardi.`);
  }
  try {
    return await response.json();
  } catch (error) {
    throw new Error(`La risposta di ${label} non è leggibile. Riprova più tardi.`);
  }
}

async function geocode(place) {
  const url = new URL(NOMINATIM_URL);
  url.searchParams.set('q', place);
  url.searchParams.set('format', 'jsonv2');
  url.searchParams.set('addressdetails', '1');
  url.searchParams.set('accept-language', 'it');
  url.searchParams.set('limit', '1');
  const matches = await fetchJson(url, {}, 'il servizio di ricerca delle località');
  if (!Array.isArray(matches)) {
    throw new Error('Il servizio di ricerca delle località ha restituito una risposta non valida.');
  }
  if (!matches.length) {
    throw new Error(`Non ho trovato «${place}». Prova con il nome completo della città o con un indirizzo.`);
  }
  const match = matches[0];
  return {
    lat: Number(match.lat),
    lon: Number(match.lon),
    label: match.name || match.display_name.split(',')[0],
    displayName: match.display_name || match.name || place
  };
}

async function geocodeTrip(names) {
  const locations = [];
  for (let index = 0; index < names.length; index += 1) {
    if (index > 0) await sleep(1100);
    showStatus(`Cerco ${names[index]}…`);
    locations.push(await geocode(names[index]));
  }
  return locations;
}

async function getRoutes(locations) {
  const coordinates = locations.map(location => `${location.lon},${location.lat}`).join(';');
  const url = new URL(`${OSRM_URL}/${coordinates}`);
  url.searchParams.set('overview', 'full');
  url.searchParams.set('geometries', 'geojson');
  url.searchParams.set('steps', 'false');
  url.searchParams.set('alternatives', 'true');
  url.searchParams.set('continue_straight', 'false');
  const data = await fetchJson(url, {}, 'il servizio di calcolo dei percorsi');
  if (data.code !== 'Ok' || !Array.isArray(data.routes) || data.routes.length === 0) {
    throw new Error('Non è stato possibile calcolare un percorso stradale tra queste località.');
  }
  return data.routes.slice(0, 3);
}

function makeOverpassQuery(lat, lon) {
  const area = 8000;
  return `[out:json][timeout:20];
nwr(around:${area},${lat},${lon})[tourism~"hotel|guest_house|motel|apartment|hostel"][name]->.lodging;
.lodging out center tags 40;
nwr(around:${area},${lat},${lon})[amenity=restaurant][name]->.restaurants;
.restaurants out center tags 60;
nwr(around:${area},${lat},${lon})[tourism~"attraction|museum|artwork|viewpoint"][name]->.tourism;
.tourism out center tags 40;
nwr(around:${area},${lat},${lon})[historic][name]->.historic;
.historic out center tags 40;
nwr(around:${area},${lat},${lon})[leisure=park][name]->.parks;
.parks out center tags 30;`;
}

async function getPlaces(location) {
  const query = makeOverpassQuery(location.lat, location.lon);
  const data = await fetchJson(OVERPASS_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8' },
    body: `data=${encodeURIComponent(query)}`
  }, 'OpenStreetMap per i luoghi della sosta', 60000);
  if (!data || !Array.isArray(data.elements)) {
    throw new Error('OpenStreetMap ha restituito una risposta non valida per i luoghi della sosta.');
  }
  return data.elements.map(element => {
    const lat = element.lat === undefined ? element.center && element.center.lat : element.lat;
    const lon = element.lon === undefined ? element.center && element.center.lon : element.lon;
    return { ...element, lat, lon, tags: element.tags || {} };
  });
}

async function getNominatimPlaces(location) {
  const latitudePadding = 8000 / 111320;
  const longitudePadding = 8000 / (111320 * Math.max(Math.cos(location.lat * Math.PI / 180), 0.1));
  const viewbox = [
    location.lon - longitudePadding,
    location.lat + latitudePadding,
    location.lon + longitudePadding,
    location.lat - latitudePadding
  ].join(',');
  const queries = [
    `hotel in ${placeCity}`,
    `restaurant in ${placeCity}`,
    `attraction in ${placeCity}`
  ];
  const elements = [];
  const failedQueries = [];

  for (const query of queries) {
    await sleep(1100);
    try {
      const url = new URL(NOMINATIM_URL);
      url.searchParams.set('q', query);
      url.searchParams.set('format', 'jsonv2');
      url.searchParams.set('accept-language', 'it');
      url.searchParams.set('addressdetails', '0');
      url.searchParams.set('extratags', '1');
      url.searchParams.set('limit', '20');
      url.searchParams.set('viewbox', viewbox);
      url.searchParams.set('bounded', '1');
      const matches = await fetchJson(url, {}, `Nominatim per «${query}»`, 12000);
      if (!Array.isArray(matches)) {
        throw new Error('Nominatim ha restituito una risposta non valida.');
      }
      matches.forEach(match => {
        const tags = { ...(match.extratags || {}) };
        if (match.category === 'tourism' && !tags.tourism) tags.tourism = match.type;
        if (match.category === 'amenity' && !tags.amenity) tags.amenity = match.type;
        if (match.name && !tags.name) tags.name = match.name;
        const lat = Number(match.lat);
        const lon = Number(match.lon);
        const id = Number(match.osm_id);
        if (Number.isFinite(lat) && Number.isFinite(lon) && Number.isInteger(id) && match.osm_type) {
          elements.push({ type: match.osm_type, id, lat, lon, tags });
        }
      });
    } catch (error) {
      failedQueries.push(query);
    }
  }
  if (!elements.length && failedQueries.length === queries.length) {
    throw new Error('Nominatim non ha risposto per nessuna categoria.');
  }
  return {
    elements,
    warning: failedQueries.length
      ? `La ricerca alternativa non ha restituito dati per: ${failedQueries.join(', ')}.`
      : ''
  };
}

function usableName(element) {
  return element.tags.name || element.tags['name:it'] || element.tags.brand || '';
}

function validCoordinate(element) {
  return Number.isFinite(element.lat) && Number.isFinite(element.lon);
}

function getOpenStreetMapUrl(element) {
  if (!['node', 'way', 'relation'].includes(element.type) || !Number.isInteger(element.id)) return '';
  return `https://www.openstreetmap.org/${element.type}/${element.id}`;
}

function getWebsiteUrl(element) {
  const raw = element.tags.website || element.tags['contact:website'];
  if (!raw) return '';
  try {
    const url = new URL(raw);
    return ['http:', 'https:'].includes(url.protocol) ? url.href : '';
  } catch (error) {
    return '';
  }
}

function createExternalLink(url, label, className = 'place-action') {
  if (!url) return null;
  const link = document.createElement('a');
  link.className = className;
  link.href = url;
  link.target = '_blank';
  link.rel = 'noopener noreferrer';
  link.textContent = label;
  return link;
}

function appendExternalLink(container, url, label, className) {
  const link = createExternalLink(url, label, className);
  if (link) container.append(link);
}

function getDirectionsUrl(element, mode) {
  const destination = `${element.lat},${element.lon}`;
  const params = new URLSearchParams({ api: '1', destination, travelmode: mode });
  return `https://www.google.com/maps/dir/?${params}`;
}

function getBookingSearchUrl(element) {
  const search = `${usableName(element)} ${placeCity}`;
  return `https://www.booking.com/searchresults.html?ss=${encodeURIComponent(search)}`;
}

function getRestaurantBookingSearchUrl(element) {
  const search = `${usableName(element)} ${placeCity} prenotazione`;
  return `https://www.google.com/search?q=${encodeURIComponent(search)}`;
}

function getHotelStars(element) {
  const raw = element.tags.stars || element.tags['hotel:stars'];
  if (!raw) return 0;
  const parsed = Number.parseInt(String(raw).match(/\d+/)?.[0] || '', 10);
  return parsed >= 3 && parsed <= 5 ? parsed : 0;
}

function getHotels(elements) {
  return elements
    .filter(element => usableName(element) && validCoordinate(element) && getHotelStars(element) >= 3)
    .sort((a, b) => getHotelStars(b) - getHotelStars(a))
    .slice(0, 12);
}

function getRestaurants(elements) {
  const seen = new Set();
  return elements.filter(element => {
    if (element.tags.amenity !== 'restaurant' || !usableName(element) || !validCoordinate(element)) return false;
    const key = `${usableName(element).toLocaleLowerCase('it')}:${element.lat.toFixed(5)}:${element.lon.toFixed(5)}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  }).slice(0, 30);
}

function getAttractions(elements) {
  const seen = new Set();
  return elements.filter(element => {
    const interesting = element.tags.tourism === 'attraction' ||
      element.tags.tourism === 'museum' ||
      element.tags.tourism === 'artwork' ||
      element.tags.tourism === 'viewpoint' ||
      Boolean(element.tags.historic) ||
      element.tags.leisure === 'park';
    if (!interesting || !usableName(element) || !validCoordinate(element)) return false;
    const key = `${usableName(element).toLocaleLowerCase('it')}:${element.lat.toFixed(5)}:${element.lon.toFixed(5)}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  }).slice(0, 12);
}

function addPlaceRow(container, element, type) {
  const row = document.createElement('div');
  row.className = 'place';
  const copy = document.createElement('div');
  copy.className = 'place-copy';
  const name = document.createElement('a');
  name.className = 'place-name';
  name.textContent = usableName(element);
  name.href = getOpenStreetMapUrl(element) || `https://www.openstreetmap.org/?mlat=${element.lat}&mlon=${element.lon}#map=17/${element.lat}/${element.lon}`;
  name.target = '_blank';
  name.rel = 'noopener noreferrer';
  const detail = document.createElement('span');
  detail.className = 'place-detail';
  if (type === 'hotel') {
    detail.textContent = element.tags.tourism === 'guest_house' ? 'B&B / guest house' : 'Struttura ricettiva';
  } else if (type === 'restaurant') {
    detail.textContent = element.tags.cuisine ? element.tags.cuisine.replace(/;/g, ', ') : 'Ristorante';
  } else {
    detail.textContent = element.tags.tourism === 'museum' ? 'Museo' :
      element.tags.historic ? 'Luogo storico' :
        element.tags.leisure === 'park' ? 'Parco' : 'Da scoprire';
  }
  copy.append(name, detail);
  row.append(copy);
  const actions = document.createElement('div');
  actions.className = 'place-actions';
  if (type === 'hotel') {
    const stars = document.createElement('span');
    stars.className = 'place-stars';
    stars.textContent = `${'★'.repeat(getHotelStars(element))} ${getHotelStars(element)} stelle`;
    row.append(stars);
    appendExternalLink(actions, getBookingSearchUrl(element), 'Verifica disponibilità');
    appendExternalLink(actions, getWebsiteUrl(element), 'Sito ufficiale');
    appendExternalLink(actions, getDirectionsUrl(element, 'driving'), 'Indicazioni');
  } else if (type === 'restaurant') {
    appendExternalLink(actions, getRestaurantBookingSearchUrl(element), 'Cerca prenotazione');
    appendExternalLink(actions, getWebsiteUrl(element), 'Sito ufficiale');
    const phone = element.tags.phone || element.tags['contact:phone'];
    if (phone) {
      const phoneLink = document.createElement('a');
      phoneLink.className = 'place-action';
      phoneLink.href = `tel:${phone.replace(/[^\d+]/g, '')}`;
      phoneLink.textContent = 'Chiama';
      actions.append(phoneLink);
    }
    appendExternalLink(actions, getDirectionsUrl(element, 'driving'), 'Indicazioni');
  } else {
    const showOnMap = document.createElement('button');
    showOnMap.className = 'place-action place-map-button';
    showOnMap.type = 'button';
    showOnMap.textContent = 'Mostra sulla mappa';
    showOnMap.addEventListener('click', () => focusPlace(element));
    actions.append(showOnMap);
    appendExternalLink(actions, getDirectionsUrl(element, 'walking'), 'Percorso a piedi');
    appendExternalLink(actions, getDirectionsUrl(element, 'driving'), 'Percorso in auto');
  }
  if (actions.childElementCount) row.append(actions);
  container.append(row);
}

function addEmptyMessage(container, message) {
  const empty = document.createElement('p');
  empty.className = 'empty-state';
  empty.textContent = message;
  container.append(empty);
}

function renderPlaces(elements, errorMessage, sourceNotice = '') {
  const hotels = getHotels(elements);
  const restaurants = getRestaurants(elements);
  const attractions = getAttractions(elements);
  const hotelContainer = document.querySelector('#hotels');
  const restaurantContainer = document.querySelector('#restaurants');
  const attractionContainer = document.querySelector('#attractions');
  const placesNote = document.querySelector('#places-note');
  placesNote.textContent = sourceNotice;
  placesNote.hidden = !sourceNotice;
  hotelContainer.replaceChildren();
  restaurantContainer.replaceChildren();
  attractionContainer.replaceChildren();
  if (errorMessage) {
    addEmptyMessage(hotelContainer, `Ricerca non disponibile. ${errorMessage}`);
    appendExternalLink(hotelContainer, `https://www.booking.com/searchresults.html?ss=${encodeURIComponent(`hotel 3 stelle ${placeCity}`)}`, 'Cerca hotel su Booking.com');
    addEmptyMessage(restaurantContainer, `Ricerca non disponibile. ${errorMessage}`);
    appendExternalLink(restaurantContainer, `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`ristoranti ${placeCity}`)}`, 'Cerca ristoranti su Google Maps');
    addEmptyMessage(attractionContainer, `Ricerca non disponibile. ${errorMessage}`);
    appendExternalLink(attractionContainer, `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`luoghi da visitare ${placeCity}`)}`, 'Cerca luoghi su Google Maps');
    document.querySelector('#restaurant-count').textContent = 'Ricerca non riuscita';
    return;
  }
  hotels.forEach(hotel => addPlaceRow(hotelContainer, hotel, 'hotel'));
  restaurants.forEach(restaurant => addPlaceRow(restaurantContainer, restaurant, 'restaurant'));
  attractions.forEach(attraction => addPlaceRow(attractionContainer, attraction, 'attraction'));
  if (!hotels.length) addEmptyMessage(hotelContainer, 'Nessuna struttura con almeno 3 stelle dichiarate trovata entro 8 km. I dati sulle stelle sono spesso incompleti: prova a controllare anche le strutture locali direttamente.');
  if (!attractions.length) addEmptyMessage(attractionContainer, 'Nessun luogo con nome trovato entro 8 km nei dati disponibili.');
  if (!restaurants.length) addEmptyMessage(restaurantContainer, 'Nessun ristorante con nome trovato entro 8 km nei dati disponibili.');
  document.querySelector('#restaurant-count').textContent = restaurants.length
    ? `${restaurants.length} ${restaurants.length === 1 ? 'luogo' : 'luoghi'}`
    : 'Nessun risultato';
}

function renderPlacesLoading() {
  const message = 'Sto caricando i risultati…';
  document.querySelector('#places-note').hidden = true;
  ['#hotels', '#restaurants', '#attractions'].forEach(selector => {
    const container = document.querySelector(selector);
    container.replaceChildren();
    addEmptyMessage(container, message);
  });
  document.querySelector('#restaurant-count').textContent = 'Ricerca in corso…';
}

function formatDistance(meters) {
  const km = meters / 1000;
  return `${km < 100 ? km.toFixed(1) : Math.round(km)} km`;
}

function formatDuration(seconds) {
  const minutes = Math.round(seconds / 60);
  const hours = Math.floor(minutes / 60);
  const remaining = minutes % 60;
  return hours ? `${hours} h ${String(remaining).padStart(2, '0')} min` : `${minutes} min`;
}

function routeDescription(index, route, shortestDistance) {
  if (index === 0) return 'Scelta principale suggerita dal servizio';
  const difference = Math.round((route.distance - shortestDistance) / 1000);
  if (difference <= 3) return 'Variante consigliata dal servizio';
  return `Circa ${difference} km in più rispetto alla più breve`;
}

function renderRoutes(routes, isWeekend) {
  const container = document.querySelector('#routes');
  container.replaceChildren();
  if (!routes.length) {
    addEmptyMessage(container, 'Il servizio non ha potuto calcolare un percorso per questo viaggio.');
    document.querySelector('#route-note').textContent = isWeekend
      ? 'La rete stradale potrebbe non essere disponibile per queste località. Puoi comunque consultare i luoghi del weekend qui sotto.'
      : 'La rete stradale potrebbe non essere disponibile per queste località. Puoi comunque consultare i luoghi della sosta qui sotto.';
    return;
  }
  const shortestDistance = Math.min(...routes.map(route => route.distance));
  routes.forEach((route, index) => {
    const option = document.createElement('button');
    option.type = 'button';
    option.className = `route-option${index === selectedRoute ? ' selected' : ''}`;
    option.setAttribute('aria-pressed', String(index === selectedRoute));
    option.setAttribute('aria-label', `Seleziona percorso ${index + 1}, ${formatDistance(route.distance)}, ${formatDuration(route.duration)}`);
    const radio = document.createElement('span');
    radio.className = 'route-radio';
    radio.setAttribute('aria-hidden', 'true');
    const info = document.createElement('span');
    info.className = 'route-info';
    const name = document.createElement('span');
    name.className = 'route-name';
    name.textContent = index === 0 ? 'Percorso suggerito' : `Alternativa ${index}`;
    const description = document.createElement('span');
    description.className = 'route-desc';
    description.textContent = routeDescription(index, route, shortestDistance);
    info.append(name, description);
    const metrics = document.createElement('span');
    metrics.className = 'route-metrics';
    const distance = document.createElement('span');
    distance.className = 'route-distance';
    distance.textContent = formatDistance(route.distance);
    const duration = document.createElement('span');
    duration.className = 'route-duration';
    duration.textContent = formatDuration(route.duration);
    metrics.append(distance, duration);
    option.append(radio, info, metrics);
    option.addEventListener('click', () => {
      selectedRoute = index;
      renderRoutes(routes, isWeekend);
      drawRoutes(routes);
    });
    container.append(option);
  });
  document.querySelector('#route-note').textContent = routes.length < 3
    ? `Il servizio ha fornito ${routes.length === 1 ? 'un percorso reale' : `${routes.length} percorsi reali`}, non tre: le alternative dipendono dalla rete stradale disponibile e non possono essere garantite per ogni tragitto. Distanza e durata sono stime stradali, senza traffico in tempo reale.`
    : 'Il servizio ha trovato tre varianti sulla rete stradale. Le durate sono stime senza traffico in tempo reale; la scelta non considera pedaggi, soste o preferenze personali.';
}

function ensureMap() {
  if (map) return true;
  if (!window.L) {
    setMapNotice('La libreria della mappa non è raggiungibile. Controlla la connessione; puoi comunque usare i risultati testuali.');
    return false;
  }
  map = window.L.map('map', { scrollWheelZoom: false });
  let hasLoadedTile = false;
  const tileLayer = window.L.tileLayer('https://tile.openstreetmap.de/{z}/{x}/{y}.png', {
    maxZoom: 19,
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a> · Tiles <a href="https://www.openstreetmap.de/germanstyle/">OpenStreetMap.de</a>'
  });
  tileLayer.on('tileload', () => {
    hasLoadedTile = true;
    setMapNotice('');
  });
  tileLayer.on('tileerror', () => {
    if (!hasLoadedTile) {
      setMapNotice('Le tessere della mappa non si caricano. Verifica la connessione; hotel e luoghi restano disponibili nell’elenco.');
    }
  });
  tileLayer.addTo(map);
  return true;
}

function setMapNotice(message) {
  const notice = document.querySelector('#map-notice');
  notice.textContent = message;
  notice.hidden = !message;
}

function drawWaypointMap(locations) {
  if (!ensureMap()) return;
  const points = locations.map(location => [location.lat, location.lon]);
  if (points.length === 1) {
    map.setView(points[0], 13);
  } else {
    map.fitBounds(window.L.latLngBounds(points), { padding: [20, 20] });
  }
  map.invalidateSize();
}

function safePopup(text) {
  const element = document.createElement('span');
  element.textContent = text;
  return element;
}

function drawRoutes(routes, locations) {
  if (!ensureMap()) return;
  routeLayers.forEach(layer => map.removeLayer(layer));
  routeLayers = [];
  routes.forEach((route, index) => {
    const layer = window.L.geoJSON(route.geometry, {
      style: { color: ROUTE_COLORS[index], weight: index === selectedRoute ? 5 : 3, opacity: index === selectedRoute ? 0.9 : 0.5 }
    });
    layer.addTo(map);
    routeLayers.push(layer);
  });
  if (!routeLayers.length) {
    map.setView([locations[1].lat, locations[1].lon], 10);
    map.invalidateSize();
    return;
  }
  const bounds = window.L.featureGroup(routeLayers).getBounds();
  if (bounds.isValid()) map.fitBounds(bounds, { padding: [20, 20] });
  map.invalidateSize();
}

function drawMarkers(locations, places) {
  if (!map) return;
  markerLayers.forEach(layer => map.removeLayer(layer));
  markerLayers = [];
  placeMarkers.clear();
  const markerStyle = [
    { radius: 7, color: '#477b64', fillColor: '#477b64' },
    { radius: 7, color: '#d08050', fillColor: '#d08050' },
    { radius: 7, color: '#756a9c', fillColor: '#756a9c' }
  ];
  locations.forEach((location, index) => {
    const marker = window.L.circleMarker([location.lat, location.lon], {
      ...markerStyle[index], fillOpacity: 1, weight: 2, opacity: 1
    }).bindPopup(safePopup(location.label)).addTo(map);
    markerLayers.push(marker);
  });
  const highlights = [
    ...getHotels(places).slice(0, 4).map(element => ({ element, type: 'hotel' })),
    ...getAttractions(places).map(element => ({ element, type: 'attraction' }))
  ];
  highlights.forEach(({ element, type }) => {
    const marker = window.L.circleMarker([element.lat, element.lon], {
      radius: type === 'attraction' ? 6 : 4,
      color: '#fffefa',
      fillColor: type === 'attraction' ? '#d08050' : '#567962',
      fillOpacity: .95,
      weight: 1
    }).bindPopup(createPlacePopup(element, type)).addTo(map);
    markerLayers.push(marker);
    placeMarkers.set(`${element.type}/${element.id}`, marker);
  });
}

function createPlacePopup(element, type) {
  const popup = document.createElement('div');
  popup.className = 'map-popup';
  const name = document.createElement('strong');
  name.textContent = usableName(element);
  const actions = document.createElement('div');
  actions.className = 'map-popup-actions';
  appendExternalLink(actions, getOpenStreetMapUrl(element), 'Scheda OSM', 'map-popup-link');
  if (type === 'attraction') {
    appendExternalLink(actions, getDirectionsUrl(element, 'walking'), 'A piedi', 'map-popup-link');
    appendExternalLink(actions, getDirectionsUrl(element, 'driving'), 'In auto', 'map-popup-link');
  } else {
    appendExternalLink(actions, getDirectionsUrl(element, 'driving'), 'Indicazioni', 'map-popup-link');
  }
  popup.append(name, actions);
  return popup;
}

function focusPlace(element) {
  const marker = placeMarkers.get(`${element.type}/${element.id}`);
  if (!marker || !map) return;
  map.setView(marker.getLatLng(), 16, { animate: true });
  marker.openPopup();
}

function drawCityMap(location, places) {
  if (!ensureMap()) return;
  drawWaypointMap([location]);
  drawMarkers([location], places);
}

function resetResults() {
  results.hidden = true;
  hideStatus();
  document.querySelector('#routes').replaceChildren();
  document.querySelector('#route-panel').hidden = false;
  document.querySelector('#route-layout').classList.remove('flight-mode');
  document.querySelector('#flight-note').hidden = true;
  setMapNotice('');
  if (map) {
    map.remove();
    map = undefined;
    routeLayers = [];
    markerLayers = [];
    placeMarkers.clear();
  }
}

form.addEventListener('submit', async event => {
  event.preventDefault();
  const isFlight = flightMode.checked;
  const isWeekend = !isFlight && weekendMode.checked;
  const names = (isFlight
    ? ['destination']
    : isWeekend ? ['origin', 'destination'] : ['origin', 'stop', 'destination'])
    .map(id => document.querySelector(`#${id}`).value.trim());
  if (names.some(name => !name)) {
    showStatus(isFlight
      ? 'Inserisci la città europea che vuoi visitare.'
      : isWeekend
        ? 'Inserisci partenza e destinazione per il weekend.'
        : 'Compila tutti e tre i campi per calcolare il viaggio.', true);
    return;
  }
  submitButton.disabled = true;
  weekendMode.disabled = true;
  travelModeInputs.forEach(input => { input.disabled = true; });
  resetResults();
  selectedRoute = 0;
  try {
    showStatus('Preparo il tuo viaggio…');
    const locations = await geocodeTrip(names);
    const destination = locations[locations.length - 1];
    const placeLocation = isFlight ? locations[0] : isWeekend ? destination : locations[1];
    placeCity = placeLocation.label;
    const placesRequest = getPlaces(placeLocation).then(
      elements => ({ elements, error: '', warning: '' }),
      async overpassError => {
        try {
          const fallback = await getNominatimPlaces(placeLocation);
          return {
            elements: fallback.elements,
            error: '',
            warning: `Overpass non è disponibile; mostro una ricerca alternativa Nominatim nell'area della città. Verifica distanze e stelle prima di prenotare. ${fallback.warning}`
          };
        } catch (nominatimError) {
          const overpassMessage = overpassError instanceof Error ? overpassError.message : 'Errore sconosciuto nel servizio Overpass.';
          const fallbackMessage = nominatimError instanceof Error ? nominatimError.message : 'Errore sconosciuto nel servizio Nominatim.';
          return {
            elements: [],
            error: `${overpassMessage} La ricerca alternativa non è riuscita: ${fallbackMessage}`,
            warning: ''
          };
        }
      }
    );

    document.querySelector('#trip-title').textContent = isFlight
      ? destination.label
      : `${locations[0].label} → ${destination.label}`;
    document.querySelector('#trip-subtitle').textContent = isFlight
      ? 'Modalità aereo · una città da visitare'
      : isWeekend
        ? 'Weekend fuori porta · viaggio diretto · itinerario in preparazione'
        : `Passando per ${locations[1].label} · itinerario in preparazione`;
    document.querySelector('#stop-heading').textContent = isFlight
      ? `Scopri ${destination.label}`
      : isWeekend
        ? `Un weekend a ${destination.label}`
        : `Una sosta a ${locations[1].label}`;
    document.querySelector('#stop-eyebrow').textContent = isFlight
      ? '03 — LA CITTÀ'
      : isWeekend ? '03 — IL WEEKEND' : '03 — FERMATI A';
    document.querySelector('#stop-location').textContent = destination.displayName;
    document.querySelector('#flight-note').hidden = !isFlight;
    document.querySelector('#route-panel').hidden = isFlight;
    document.querySelector('#route-layout').classList.toggle('flight-mode', isFlight);
    renderPlacesLoading();
    results.hidden = false;
    if (isFlight) {
      drawCityMap(destination, []);
    } else {
      document.querySelector('#routes').replaceChildren();
      document.querySelector('#route-note').textContent = 'Calcolo le alternative di percorso…';
      drawWaypointMap(locations);
      drawMarkers(locations, []);
    }
    results.scrollIntoView({ behavior: 'smooth', block: 'start' });
    showStatus(isFlight
      ? 'Mappa pronta; carico i luoghi della città. Con rete mobile la ricerca può richiedere fino a un minuto…'
      : 'Mappa pronta; carico i luoghi e calcolo il percorso. Con rete mobile la ricerca può richiedere fino a un minuto…');
    const placesDisplayRequest = placesRequest.then(({ elements, error, warning }) => {
      renderPlaces(elements, error, warning);
      if (isFlight) {
        drawMarkers([destination], elements);
      } else {
        drawMarkers(locations, elements);
        if (warning) showStatus(warning, true);
        else if (!error) showStatus('Luoghi caricati; completo il calcolo del percorso…');
      }
      return { error, warning };
    });

    let routes = [];
    let routeError = '';
    if (!isFlight) {
      try {
        routes = await getRoutes(locations);
      } catch (error) {
        routeError = error instanceof Error ? error.message : 'Errore sconosciuto nel calcolo dei percorsi.';
      }
      const routeCount = `${routes.length} ${routes.length === 1 ? 'percorso disponibile' : 'percorsi disponibili'}`;
      document.querySelector('#trip-subtitle').textContent = isWeekend
        ? `Weekend fuori porta · viaggio diretto · ${routeCount}`
        : `Passando per ${locations[1].label} · ${routeCount}`;
      renderRoutes(routes, isWeekend);
      drawRoutes(routes, locations);
    }
    const { error: placesError, warning: placesWarning } = await placesDisplayRequest;
    const warnings = [];
    if (routeError) warnings.push(`Non ho potuto calcolare i percorsi: ${routeError}`);
    if (placesError) warnings.push(`La ricerca dei luoghi non è riuscita: ${placesError}`);
    if (placesWarning) warnings.push(placesWarning);
    if (warnings.length) showStatus(`Ricerca completata con avvisi. ${warnings.join(' ')}`, true);
    else hideStatus();
    results.scrollIntoView({ behavior: 'smooth', block: 'start' });
  } catch (error) {
    showStatus(error instanceof Error ? error.message : 'Si è verificato un errore inatteso. Riprova.', true);
  } finally {
    submitButton.disabled = false;
    updateTravelMode();
    travelModeInputs.forEach(input => { input.disabled = false; });
  }
});

document.querySelector('#new-search').addEventListener('click', () => {
  document.querySelector(flightMode.checked ? '#destination' : '#origin').focus();
  window.scrollTo({ top: 0, behavior: 'smooth' });
});

if (window.location.protocol === 'file:') {
  showStatus('Hai aperto il file direttamente. Per caricare mappa e dati, apri Fuoriporta da un indirizzo http:// o https://.', true);
}
