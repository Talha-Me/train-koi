import React, { useState, useMemo, useEffect, useRef } from 'react';
import { useParams, Link } from 'react-router-dom';
import { MapContainer, TileLayer, Marker, Tooltip, Polyline, useMap, useMapEvents, GeoJSON } from 'react-leaflet';
import L from 'leaflet';
import { io } from 'socket.io-client';
import { trains } from '../data/trainData';
import { stationCoords } from '../data/stationCoords';
import { trainProfiles } from '../data/trainProfiles';
import allStationsData from '../data/allStations.json';
import railData from '../data/railway.json';
import SmoothTrainMarker from './components/SmoothTrainMarker';
import OppositeTrainMarker from './components/OppositeTrainMarker';
import TrainPopupCard from './components/TrainPopupCard';
import LineDiagramView from './components/LineDiagramView';
import CoachPositionView from './components/CoachPositionView';
import StationAlarmModal, { alarmAudioPlayer } from './components/StationAlarmModal';
import AdsterraAd from '../components/AdsterraAd';
import {
  calculateDistance,
  calculateBearing,
  projectPointOnSegment,
  distToSegment,
  snapToRailCorridor,
  alignBearingToTravelDirection,
  calculateLegFraction
} from './utils/trainLogic';
const TrainJourney3D = React.lazy(() => import('../components/TrainJourney3D'));

// প্রোডাকশন ও লোকাল ডায়নামিক URL
const SOCKET_URL = window.location.hostname === "localhost"
  ? "http://localhost:5001"
  : "https://train-koi.onrender.com";

const API_URL = window.location.hostname === "localhost"
  ? "http://localhost:5001/api"
  : "https://train-koi.onrender.com/api";

const socket = io(SOCKET_URL, {
  transports: ['websocket', 'polling']
});

// =========================================================================
// ১. পিওর ইনলাইন ভেক্টর আইকন (কোনো থার্ড-পার্টি লাইব্রেরি নেই)
// =========================================================================
const ArrowLeftIcon = () => (
  <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
    <path d="M19 12H5M12 19l-7-7 7-7"/>
  </svg>
);

const RefreshIcon = ({ spin }) => (
  <svg style={{ animation: spin ? 'spin 0.8s linear infinite' : 'none' }} width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
    <path d="M21.5 2v6h-6M21.34 15.57a10 10 0 1 1-.57-8.38l5.67-1.19"/>
  </svg>
);

const ClockIcon = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
    <circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/>
  </svg>
);

const LocationPinIcon = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z"/><circle cx="12" cy="10" r="3"/>
  </svg>
);

const ChevronDownIcon = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
    <polyline points="6 9 12 15 18 9"/>
  </svg>
);

const ChevronUpIcon = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
    <polyline points="18 15 12 9 6 15"/>
  </svg>
);

const TrainFrontIcon = ({ size = 16, color = "#ffffff" }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
    <rect x="4" y="3" width="16" height="16" rx="2" />
    <path d="M4 11h16" />
    <path d="M12 3v8" />
    <path d="m8 19-2 3" />
    <path d="m16 19 2 3" />
    <circle cx="8" cy="15" r="1.2" fill={color} />
    <circle cx="16" cy="15" r="1.2" fill={color} />
  </svg>
);

const TrainBadge = ({ speed = 0, isMoving = true }) => (
  <div style={{
    position: 'relative',
    width: '28px',
    height: '28px',
    borderRadius: '50%',
    background: '#006a4e',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    boxShadow: '0 0 0 4px rgba(0, 106, 78, 0.25), 0 4px 10px rgba(0, 0, 0, 0.25)',
    zIndex: 6,
    animation: isMoving ? 'pulseGlow 2s infinite' : 'none'
  }}>
    <TrainFrontIcon size={16} color="#ffffff" />
  </div>
);

// =========================================================================
// ২. সহজ বাংলা সংখ্যা ও সময়ের হেল্পার
// =========================================================================
const toBn = (num) => {
  if (num === null || num === undefined) return '';
  const bnDigits = ['০', '১', '২', '৩', '৪', '৫', '৬', '৭', '৮', '৯'];
  return String(num).replace(/[0-9]/g, (d) => bnDigits[parseInt(d, 10)]);
};

const normalizeStationName = (name) => {
  if (!name || typeof name !== 'string') return '';
  return name
    .replace(/জংশন|জং|Junction|Jn|বাইপাস|Bypass/gi, '')
    .replace(/\s+/g, ' ')
    .replace(/\u09DC/g, '\u09A1\u09BC')
    .replace(/\u09A1\u09BC/g, 'ড়')
    .trim();
};

const getStationCoords = (stationName) => {
  if (!stationName) return null;
  const clean = stationName.trim();
  if (stationCoords[clean]) return stationCoords[clean];

  const match = clean.match(/^([^(]+)(?:\(([^)]+)\))?/);
  const rawBn = match ? match[1].trim() : clean;
  const rawEn = match && match[2] ? match[2].trim() : '';

  const normBn = normalizeStationName(rawBn);
  const normEn = normalizeStationName(rawEn).toLowerCase();

  for (const [key, coords] of Object.entries(stationCoords)) {
    const kNorm = normalizeStationName(key).toLowerCase();
    if (kNorm.includes(normBn.toLowerCase()) || (normEn && kNorm.includes(normEn))) {
      return coords;
    }
  }

  for (const [key, data] of Object.entries(allStationsData)) {
    const bNorm = normalizeStationName(data.nameBn);
    const eNorm = normalizeStationName(data.nameEn).toLowerCase();
    if (bNorm === normBn || (normEn && eNorm === normEn)) {
      return [data.lat, data.lng];
    }
    if (bNorm.includes(normBn) || (normEn && eNorm.includes(normEn))) {
      return [data.lat, data.lng];
    }
  }

  return null;
};

const parseToMinutes = (timeStr) => {
  if (!timeStr || typeof timeStr !== 'string' || ["START", "END", "---"].includes(timeStr.trim())) return null;
  const match = timeStr.trim().toLowerCase().match(/(\d+):(\d+)\s*(am|pm)/);
  if (!match) return null;
  let [, hrs, mins, mod] = match;
  let h = parseInt(hrs, 10);
  if (mod === 'pm' && h < 12) h += 12;
  if (mod === 'am' && h === 12) h = 0;
  return h * 60 + parseInt(mins, 10);
};

const minutesToTime = (totalMinutes) => {
  if (totalMinutes === null || isNaN(totalMinutes)) return '--:--';
  let mins = Math.round(totalMinutes);
  mins = ((mins % 1440) + 1440) % 1440;
  let h = Math.floor(mins / 60);
  let m = mins % 60;
  let mod = h >= 12 ? 'PM' : 'AM';
  h = h % 12 || 12;
  return `${toBn(h)}:${toBn(m.toString().padStart(2, '0'))} ${mod}`;
};

// হাই-পারফরম্যান্স স্পেশাল গ্রিড স্ন্যাপ-টু-রেল মেথড
const getTrackSnapAndDistance = (lat, lng, geojson) => {
  const result = snapToRailCorridor(lat, lng, geojson || railData);
  return { point: result.point, distance: result.distanceKm, bearing: result.bearing };
};

const getSnappedPoint = (lat, lng, geojson) => {
  return snapToRailCorridor(lat, lng, geojson || railData).point;
};

const formatDelay = (minutes, short = false) => {
  if (!minutes || minutes <= 5) return 'সময়মতো চলছে (অন টাইম)';
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (short) {
    if (h > 0 && m > 0) return `+${toBn(h)}ঘ ${toBn(m)}মি`;
    if (h > 0) return `+${toBn(h)}ঘ`;
    return `+${toBn(m)}মি`;
  }
  if (h > 0 && m > 0) return `${toBn(h)} ঘণ্টা ${toBn(m)} মিনিট বিলম্বে`;
  if (h > 0) return `${toBn(h)} ঘণ্টা বিলম্বে`;
  return `${toBn(m)} মিনিট বিলম্বে`;
};

const formatDelaySimple = (minutes) => formatDelay(minutes, false);

const formatMinutesHuman = (minutes) => {
  if (!minutes || minutes === 0) return '০ মিনিট';
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (h > 0 && m > 0) return `${toBn(h)} ঘণ্টা ${toBn(m)} মিনিট`;
  if (h > 0) return `${toBn(h)} ঘণ্টা`;
  return `${toBn(m)} মিনিট`;
};

const formatMinutesToBanglaTime = (totalMinutes) => {
  if (totalMinutes === null || isNaN(totalMinutes)) return '--:--';
  let mins = Math.round(totalMinutes);
  mins = ((mins % 1440) + 1440) % 1440;
  let h = Math.floor(mins / 60);
  let m = mins % 60;
  return `${toBn(h.toString().padStart(2, '0'))}:${toBn(m.toString().padStart(2, '0'))}`;
};

const MapCameraController = ({
  center,
  isRunning,
  scheduleData,
  onZoomChange,
  showOtherTrains,
  onToggleOtherTrains,
  oppositeCoords,
  oppositeTrain
}) => {
  const map = useMap();
  const [autoFollow, setAutoFollow] = useState(true);
  const isProgrammaticMoveRef = useRef(false);

  useMapEvents({
    dragstart: () => {
      setAutoFollow(false);
    },
    zoomstart: () => {
      if (!isProgrammaticMoveRef.current) {
        setAutoFollow(false);
      }
    },
    zoomend: () => {
      if (onZoomChange) {
        onZoomChange(map.getZoom());
      }
    }
  });

  useEffect(() => {
    if (autoFollow && center && !isNaN(center[0]) && !isNaN(center[1])) {
      isProgrammaticMoveRef.current = true;
      map.panTo(center, { animate: true, duration: 0.6 });
      setTimeout(() => {
        isProgrammaticMoveRef.current = false;
      }, 700);
    }
  }, [center, autoFollow, map]);

  const handleRecenter = (e) => {
    e.stopPropagation();
    if (center && !isNaN(center[0]) && !isNaN(center[1])) {
      isProgrammaticMoveRef.current = true;
      map.flyTo(center, Math.max(map.getZoom(), 12), { duration: 0.8 });
      setAutoFollow(true);
      setTimeout(() => {
        isProgrammaticMoveRef.current = false;
      }, 900);
    }
  };

  const handleFitRoute = (e) => {
    e.stopPropagation();
    const validCoords = scheduleData.filter((s) => s.coords).map((s) => s.coords);
    if (validCoords.length > 0) {
      isProgrammaticMoveRef.current = true;
      const bounds = L.latLngBounds(validCoords);
      map.fitBounds(bounds, { padding: [40, 40] });
      setAutoFollow(false);
      setTimeout(() => {
        isProgrammaticMoveRef.current = false;
      }, 900);
    }
  };

  return (
    <div
      style={{
        position: 'absolute',
        bottom: '24px',
        right: '16px',
        zIndex: 1000,
        display: 'flex',
        flexDirection: 'column',
        gap: '8px',
        alignItems: 'flex-end',
        pointerEvents: 'auto'
      }}
    >
      {/* রিকেন্দ্রীকরণ বা ট্রেনে ফোকাস বাটন */}
      {!autoFollow && isRunning && (
        <button
          type="button"
          onClick={handleRecenter}
          style={{
            background: '#ffffff',
            color: '#006a4e',
            border: '2px solid #006a4e',
            borderRadius: '24px',
            padding: '8px 14px',
            fontSize: '12.5px',
            fontWeight: '800',
            cursor: 'pointer',
            boxShadow: '0 4px 14px rgba(0, 106, 78, 0.25)',
            display: 'flex',
            alignItems: 'center',
            gap: '6px',
            transition: 'all 0.2s cubic-bezier(0.4, 0, 0.2, 1)'
          }}
          title="ট্রেনের বর্তমান অবস্থানে ফিরে যান"
        >
          <span style={{ fontSize: '15px' }}>📍</span>
          <span>ট্রেনে ফোকাস</span>
        </button>
      )}

      {/* বিপরীত ট্রেনে ফোকাস বাটন */}
      {oppositeTrain && oppositeCoords && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            isProgrammaticMoveRef.current = true;
            map.flyTo(oppositeCoords, Math.max(map.getZoom(), 12), { duration: 0.8 });
            setAutoFollow(false);
            setTimeout(() => {
              isProgrammaticMoveRef.current = false;
            }, 900);
          }}
          style={{
            background: 'rgba(255, 255, 255, 0.95)',
            color: '#ea580c',
            border: '1.5px solid #fdba74',
            borderRadius: '24px',
            padding: '6px 12px',
            fontSize: '12px',
            fontWeight: '800',
            cursor: 'pointer',
            boxShadow: '0 2px 8px rgba(234, 88, 12, 0.15)',
            display: 'flex',
            alignItems: 'center',
            gap: '5px',
            backdropFilter: 'blur(4px)',
            transition: 'all 0.2s ease'
          }}
          title={`বিপরীত ট্রেন ${oppositeTrain.name.split('(')[0]} (${toBn(oppositeTrain.id)}) এ ফোকাস করুন`}
        >
          <span style={{ fontSize: '13px' }}>🔄</span>
          <span>বিপরীত ট্রেন ({toBn(oppositeTrain.id)})</span>
        </button>
      )}

      {/* পুরো রুট এক নজরে দেখার বাটন */}
      <button
        type="button"
        onClick={handleFitRoute}
        style={{
          background: 'rgba(255, 255, 255, 0.95)',
          color: '#334155',
          border: '1.5px solid #cbd5e1',
          borderRadius: '24px',
          padding: '6px 12px',
          fontSize: '12px',
          fontWeight: '700',
          cursor: 'pointer',
          boxShadow: '0 2px 8px rgba(0,0,0,0.12)',
          display: 'flex',
          alignItems: 'center',
          gap: '5px',
          backdropFilter: 'blur(4px)',
          transition: 'all 0.2s ease'
        }}
        title="পুরো ট্রেনের রুট এক নজরে দেখুন"
      >
        <span style={{ fontSize: '13px' }}>🗺️</span>
        <span>পুরো রুট</span>
      </button>

      {/* অন্যান্য সচল ট্রেন টগল বাটন */}
      {onToggleOtherTrains && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onToggleOtherTrains();
          }}
          style={{
            background: showOtherTrains ? '#f0fdf4' : 'rgba(255, 255, 255, 0.95)',
            color: showOtherTrains ? '#166534' : '#64748b',
            border: `1.5px solid ${showOtherTrains ? '#86efac' : '#cbd5e1'}`,
            borderRadius: '24px',
            padding: '5px 11px',
            fontSize: '11.5px',
            fontWeight: '700',
            cursor: 'pointer',
            boxShadow: '0 2px 6px rgba(0,0,0,0.08)',
            display: 'flex',
            alignItems: 'center',
            gap: '5px',
            backdropFilter: 'blur(4px)',
            transition: 'all 0.2s ease'
          }}
          title="ম্যাপে অন্যান্য চলমান ট্রেন দেখানো চালু বা বন্ধ করুন"
        >
          <span style={{ fontSize: '12px' }}>🚆</span>
          <span>অন্যান্য ট্রেন: {showOtherTrains ? 'অন' : 'অফ'}</span>
        </button>
      )}
    </div>
  );
};

/**
 * calculateTrainCorridorState
 * Pure function to calculate current position, speed, bearing, and segment
 * for any train (main train or opposite pair train) along the railway corridor.
 */
function calculateTrainCorridorState({ train, scheduleData, liveData, currentTime, railData }) {
  if (!train || scheduleData.length === 0) {
    return {
      lat: 23.81,
      lng: 90.41,
      speed: 0,
      mode: 'OFFLINE',
      isRunning: false,
      segmentIndex: 0,
      delay: 0,
      currentKm: 0,
      totalKm: 1,
      progressPct: 0
    };
  }

  const nowObj = new Date(currentTime);
  const currentMinWithSec = nowObj.getHours() * 60 + nowObj.getMinutes() + nowObj.getSeconds() / 60;
  const startMin = scheduleData[0].effectiveMin;
  const endMin = scheduleData[scheduleData.length - 1].effectiveMin;
  const isCrossDay = endMin < startMin;
  const totalKm = scheduleData[scheduleData.length - 1].km || 450;

  const daysInBangla = ["রবিবার", "সোমবার", "মঙ্গলবার", "বুধবার", "বৃহস্পতিবার", "শুক্রবার", "শনিবার"];
  const todayName = daysInBangla[nowObj.getDay()];
  const yesterdayDate = new Date(currentTime);
  yesterdayDate.setDate(nowObj.getDate() - 1);
  const yesterdayName = daysInBangla[yesterdayDate.getDay()];
  const isTodayOff = train.offDay.includes(todayName);
  const startedYesterday = isCrossDay && !train.offDay.includes(yesterdayName);

  const getScheduledState = () => {
    const MAX_DELAY_TOLERANCE_MIN = 210; // ৩.৫ ঘণ্টা (২১০ মিনিট)
    let inSchedule = false;
    if (isCrossDay) {
      inSchedule =
        (currentMinWithSec >= startMin - 60 && !isTodayOff) ||
        (currentMinWithSec <= endMin + MAX_DELAY_TOLERANCE_MIN && startedYesterday);
    } else {
      inSchedule =
        currentMinWithSec >= startMin - 60 &&
        currentMinWithSec <= endMin + MAX_DELAY_TOLERANCE_MIN &&
        !isTodayOff;
    }

    if (!inSchedule) {
      const firstCoords = scheduleData[0].coords || [23.7316, 90.4267];
      return {
        lat: firstCoords[0],
        lng: firstCoords[1],
        speed: 0,
        mode: 'OFFLINE',
        isRunning: false,
        isTodayOff,
        segmentIndex: 0,
        delay: 0,
        currentKm: 0,
        totalKm,
        progressPct: 0,
        isAtStation: true
      };
    }

    let segIdx = 0;
    let ratio = 0;
    let isAtStation = false;

    for (let i = 0; i < scheduleData.length - 1; i++) {
      const s1 = scheduleData[i];
      const s2 = scheduleData[i + 1];
      let tDep = s1.depMin !== null ? s1.depMin : s1.effectiveMin;
      let tArr = s2.arrMin !== null ? s2.arrMin : s2.effectiveMin;

      let evalNow = currentMinWithSec;
      if (isCrossDay) {
        if (evalNow < 500) evalNow += 1440;
        if (tDep < 500) tDep += 1440;
        if (tArr < 500) tArr += 1440;
      }

      if (evalNow >= tDep && evalNow <= tArr) {
        segIdx = i;
        const diff = tArr - tDep;
        ratio = diff > 0 ? (evalNow - tDep) / diff : 0;
        isAtStation = false;
        break;
      } else if (evalNow < tDep && i === 0) {
        segIdx = 0;
        ratio = 0;
        isAtStation = true;
        break;
      } else if (i > 0) {
        const prevArr = s1.arrMin !== null ? s1.arrMin : s1.effectiveMin;
        let evalPrevArr = prevArr;
        if (isCrossDay && evalPrevArr < 500) evalPrevArr += 1440;
        if (evalNow >= evalPrevArr && evalNow < tDep) {
          segIdx = i;
          ratio = 0;
          isAtStation = true;
          break;
        }
      }
    }

    const c1 = scheduleData[segIdx]?.coords || [23.7316, 90.4267];
    const c2 = scheduleData[segIdx + 1]?.coords || c1;
    const interpLat = c1[0] + ratio * (c2[0] - c1[0]);
    const interpLng = c1[1] + ratio * (c2[1] - c1[1]);
    const snapResult = snapToRailCorridor(interpLat, interpLng, railData);
    const alignedBearing = alignBearingToTravelDirection(
      snapResult.bearing,
      c1[0], c1[1],
      c2[0], c2[1]
    );

    const kmStart = scheduleData[segIdx]?.km || 0;
    const kmEnd = scheduleData[segIdx + 1]?.km || kmStart + 30;
    const curKm = Math.round(kmStart + ratio * (kmEnd - kmStart));
    const progPct = Math.min(100, Math.max(0, Math.round((curKm / totalKm) * 100)));
    const legFraction = calculateLegFraction(curKm, kmStart, kmEnd);
    const distToNext = Math.max(0, Number(((1 - ratio) * (kmEnd - kmStart)).toFixed(1)));

    return {
      lat: snapResult.point[0],
      lng: snapResult.point[1],
      bearing: alignedBearing,
      speed: isAtStation ? 0 : 52,
      mode: 'SCHEDULED',
      isRunning: true,
      segmentIndex: segIdx,
      segmentRatio: ratio,
      legFraction,
      delay: 0,
      currentKm: curKm,
      totalKm,
      progressPct: progPct,
      isAtStation,
      distToNextKm: distToNext,
      lastSeen: null
    };
  };

  const rawLat = Number(liveData?.lat || liveData?.lastLocation?.lat);
  const rawLng = Number(liveData?.lng || liveData?.lastLocation?.lng);
  const updateTime = liveData?.updatedAt || liveData?.lastLocation?.updatedAt;

  if (liveData && liveData.source !== 'SCHEDULED' && liveData.mode !== 'SCHEDULED' && !isNaN(rawLat) && !isNaN(rawLng) && rawLat !== 0 && rawLng !== 0) {
    const lastUpdateTs = updateTime ? new Date(updateTime).getTime() : currentTime;
    const diffInMin = Math.max(0, (currentTime - lastUpdateTs) / (1000 * 60));

    let mode = 'LIVE';
    // ট্রেনের গতি নির্ধারণ (০ হলে যেন জাভাস্ক্রিপ্টের '||' অপরেটর ফলব্যাক ৫০ না বানিয়ে দেয়!)
    const hasRawSpeed = liveData.speed !== undefined && liveData.speed !== null && !isNaN(liveData.speed);
    let baseSpeed = hasRawSpeed ? Math.max(0, Math.round(Number(liveData.speed))) : 50;
    let currentSpeed = baseSpeed;

    if (diffInMin <= 10) {
      mode = 'LIVE';
    } else if (diffInMin <= 120) {
      mode = 'PREDICTED';
      if (diffInMin > 30) {
        const reductionProgress = Math.min(1, (diffInMin - 30) / 60);
        currentSpeed = Math.max(15, baseSpeed - (baseSpeed - 15) * reductionProgress);
      }
    } else {
      return getScheduledState();
    }

    const delay = Math.min(210, liveData.delay || 0);

    let bestSeg = 0;
    let minErr = Infinity;
    let bestRatio = 0;

    for (let i = 0; i < scheduleData.length - 1; i++) {
      const c1 = scheduleData[i].coords;
      const c2 = scheduleData[i + 1].coords;
      if (c1 && c2) {
        const seg = distToSegment([rawLat, rawLng], c1, c2);
        const penalty = seg.projRatio <= 0 || seg.projRatio >= 1 ? 3 : 0;
        const err = seg.crossDist + penalty;
        if (err < minErr) {
          minErr = err;
          bestSeg = i;
          bestRatio = seg.projRatio;
        }
      }
    }

    let sLat, sLng;
    const kmStart = scheduleData[bestSeg]?.km || 0;
    const kmEnd = scheduleData[bestSeg + 1]?.km || kmStart + 30;
    let curKm = Math.round(kmStart + bestRatio * (kmEnd - kmStart));
    let progPct = Math.min(100, Math.max(0, Math.round((curKm / totalKm) * 100)));

    if (diffInMin > 1 && currentSpeed > 0) {
      const advancedKm = (currentSpeed / 60) * diffInMin;
      const targetKm = Math.min(totalKm, curKm + advancedKm);

      for (let i = 0; i < scheduleData.length - 1; i++) {
        const s1Km = scheduleData[i]?.km || 0;
        const s2Km = scheduleData[i + 1]?.km || (s1Km + 30);
        if (targetKm >= s1Km && targetKm <= s2Km) {
          bestSeg = i;
          bestRatio = s2Km > s1Km ? (targetKm - s1Km) / (s2Km - s1Km) : 0;
          break;
        }
      }

      const c1 = scheduleData[bestSeg]?.coords || [rawLat, rawLng];
      const c2 = scheduleData[bestSeg + 1]?.coords || c1;
      const interpLat = c1[0] + bestRatio * (c2[0] - c1[0]);
      const interpLng = c1[1] + bestRatio * (c2[1] - c1[1]);
      const snapRes = snapToRailCorridor(interpLat, interpLng, railData);
      sLat = snapRes.point[0];
      sLng = snapRes.point[1];
      curKm = Math.round(targetKm);
      progPct = Math.min(100, Math.max(0, Math.round((curKm / totalKm) * 100)));
    } else {
      const snapRes = snapToRailCorridor(rawLat, rawLng, railData);
      sLat = snapRes.point[0];
      sLng = snapRes.point[1];
    }

    const c1 = scheduleData[bestSeg]?.coords || [sLat, sLng];
    const c2 = scheduleData[bestSeg + 1]?.coords || c1;
    const snapRes = snapToRailCorridor(sLat, sLng, railData);
    const alignedBearing = alignBearingToTravelDirection(
      snapRes.bearing,
      c1[0], c1[1],
      c2[0], c2[1]
    );
    const legFraction = calculateLegFraction(curKm, kmStart, kmEnd);

    const nextStCoords = scheduleData[bestSeg + 1]?.coords;
    const aerialDist = nextStCoords ? calculateDistance(sLat, sLng, nextStCoords[0], nextStCoords[1]) : 0;
    const distToNext = kmEnd > kmStart ? Math.max(0, Number(((1 - bestRatio) * (kmEnd - kmStart)).toFixed(1))) : Number(aerialDist.toFixed(1));

    // বাস্তবসম্মত স্টেশন এন্ট্রি ও ডেসিলারেশন ফিজিক্স (Deceleration Physics)
    if (distToNext <= 0.25 || aerialDist <= 0.25) {
      // প্ল্যাটফর্মের একদম বাফার বা স্টপে গতি ০ থেকে সর্বোচ্চ ৮ কিমি
      currentSpeed = currentSpeed > 0 ? Math.min(currentSpeed, 8) : 0;
    } else if (distToNext <= 0.8 || aerialDist <= 0.8) {
      // ৮০০ মিটারের মধ্যে ইয়ার্ড সিগন্যালে গতি সর্বোচ্চ ১৫ কিমি
      currentSpeed = Math.min(currentSpeed, 15);
    } else if (distToNext <= 1.8 || aerialDist <= 1.8) {
      // আউটার পয়েন্টে গতি সর্বোচ্চ ২৫-৩০ কিমি
      currentSpeed = Math.min(currentSpeed, 28);
    }

    const isAtStation = (distToNext < 0.3 || aerialDist < 0.3) && currentSpeed <= 10;

    return {
      lat: sLat,
      lng: sLng,
      bearing: alignedBearing,
      speed: currentSpeed,
      mode,
      lastSeen: Math.floor(diffInMin),
      isRunning: true,
      segmentIndex: bestSeg,
      segmentRatio: bestRatio,
      legFraction,
      delay,
      currentKm: curKm,
      totalKm,
      progressPct: progPct,
      isAtStation,
      distToNextKm: distToNext
    };
  }

  return getScheduledState();
}

// =========================================================================
// ৩. মূল ট্র্যাকিং পেজ কম্পোনেন্ট
// =========================================================================
const TrackingPage = () => {
  const { trainId } = useParams();
  const [liveData, setLiveData] = useState(null);
  const [currentTime, setCurrentTime] = useState(Date.now());
  const [isTraveler, setIsTraveler] = useState(null);
  const [isSharing, setIsSharing] = useState(false);
  const [showModal, setShowModal] = useState(false);
  const [shareStatusText, setShareStatusText] = useState('');
  const [activeTab, setActiveTab] = useState('timeline'); // 'timeline', 'delay'
  const [expandedSegments, setExpandedSegments] = useState({});
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [show3DView, setShow3DView] = useState(false);
  const lastGpsRef = useRef(null);
  const wakeLockRef = useRef(null);
  const lastSentTsRef = useRef(0);
  const [sharedPingsCount, setSharedPingsCount] = useState(0);
  const [mapZoom, setMapZoom] = useState(10);
  const prevSpeedRef = useRef(null);
  const [oppositeLiveData, setOppositeLiveData] = useState(null);
  const [allActiveTrains, setAllActiveTrains] = useState([]);
  const [selectedTrainPopup, setSelectedTrainPopup] = useState(null);
  const [showOtherTrains, setShowOtherTrains] = useState(true);

  // স্টেশন অ্যালার্ম স্টেট
  const [stationAlarm, setStationAlarm] = useState(() => {
    try {
      const saved = localStorage.getItem(`station_alarm_${trainId}`);
      return saved ? JSON.parse(saved) : null;
    } catch {
      return null;
    }
  });
  const [isAlarmModalOpen, setIsAlarmModalOpen] = useState(false);
  const [isAlarmRinging, setIsAlarmRinging] = useState(false);
  const [snoozeUntil, setSnoozeUntil] = useState(null);
  const alarmDismissedRef = useRef(false);

  // Screen Wake Lock API - prevents mobile browser from sleeping during live sharing
  const requestWakeLock = async () => {
    if ('wakeLock' in navigator) {
      try {
        wakeLockRef.current = await navigator.wakeLock.request('screen');
      } catch (err) {
        console.log('WakeLock request error:', err);
      }
    }
  };

  const releaseWakeLock = () => {
    if (wakeLockRef.current) {
      wakeLockRef.current.release().catch(() => {});
      wakeLockRef.current = null;
    }
  };

  useEffect(() => {
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible' && isSharing) {
        requestWakeLock();
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [isSharing]);

  const train = useMemo(() => trains.find((t) => t.id === parseInt(trainId, 10)), [trainId]);
  const profile = useMemo(() => (train ? trainProfiles[train.id] || null : null), [train]);

  // বিপরীত জোড়া ট্রেন স্বয়ংক্রিয়ভাবে শনাক্তকরণ (যেমন: ৭০১ এর বিপরীত ৭০২)
  const oppositeTrain = useMemo(() => {
    if (!train) return null;
    const baseName = train.name.split('(')[0].trim();
    return (
      trains.find((t) => t.id !== train.id && t.name.split('(')[0].trim() === baseName) ||
      trains.find((t) => t.id !== train.id && t.from === train.to && t.to === train.from) ||
      null
    );
  }, [train]);

  useEffect(() => {
    if (train) {
      const trainName = train.name.split('(')[0].trim();
      document.title = `${trainName} (${trainId}) লাইভ ট্রেন ট্র্যাকিং - TrainKoi`;
      return () => {
        document.title = "TrainKoi - লাইভ ট্রেন ট্র্যাকিং";
      };
    }
  }, [train, trainId]);

  useEffect(() => {
    const timer = setInterval(() => setCurrentTime(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => {
      if (isTraveler === null) setShowModal(true);
    }, 3000);
    return () => clearTimeout(timer);
  }, [isTraveler]);

  const fetchLiveStatus = async () => {
    if (!trainId) return;
    setIsRefreshing(true);
    try {
      const res = await fetch(`${API_URL}/train-location/${trainId}`);
      if (res.ok) {
        const data = await res.json();
        if (data) setLiveData(data);
      }
    } catch (err) {
      console.error("Auto-sync fetch error:", err);
    } finally {
      setTimeout(() => setIsRefreshing(false), 600);
    }
  };

  const fetchOppositeStatus = async () => {
    if (!oppositeTrain) return;
    try {
      const res = await fetch(`${API_URL}/train-location/${oppositeTrain.id}`);
      if (res.ok) {
        const data = await res.json();
        if (data) setOppositeLiveData(data);
      }
    } catch (err) {
      // silent fallback
    }
  };

  const fetchAllActiveTrains = async () => {
    try {
      const res = await fetch(`${API_URL}/live-trains`);
      if (res.ok) {
        const data = await res.json();
        if (data && data.success && Array.isArray(data.data)) {
          setAllActiveTrains(data.data);
        } else if (data && Array.isArray(data.trains)) {
          setAllActiveTrains(data.trains);
        }
      }
    } catch (err) {
      // silent fallback
    }
  };

  useEffect(() => {
    fetchLiveStatus();
    fetchOppositeStatus();
    fetchAllActiveTrains();

    const syncInterval = setInterval(() => {
      fetchLiveStatus();
      fetchOppositeStatus();
      fetchAllActiveTrains();
    }, 20000);

    const handleReceiveLocation = (data) => {
      if (Number(data.trainId) === Number(trainId)) {
        setLiveData(data);
      }
      if (oppositeTrain && Number(data.trainId) === Number(oppositeTrain.id)) {
        setOppositeLiveData(data);
      }
      setAllActiveTrains((prev) => {
        const idx = prev.findIndex((item) => Number(item.trainId) === Number(data.trainId));
        if (idx !== -1) {
          const updated = [...prev];
          updated[idx] = { ...updated[idx], ...data };
          return updated;
        }
        return [...prev, data];
      });
    };

    socket.on("receive_location", handleReceiveLocation);

    return () => {
      clearInterval(syncInterval);
      socket.off("receive_location", handleReceiveLocation);
    };
  }, [trainId, oppositeTrain]);

  const scheduleData = useMemo(() => {
    if (!train) return [];
    return train.stations.map((st, i) => {
      const arrMin = parseToMinutes(st.arrival);
      const depMin = parseToMinutes(st.departure);
      const effectiveMin = arrMin !== null ? arrMin : depMin;
      const coords = getStationCoords(st.name);
      return {
        ...st,
        idx: i,
        arrMin,
        depMin,
        effectiveMin,
        coords,
        km: st.km !== undefined ? st.km : 0
      };
    });
  }, [train]);

  const oppositeScheduleData = useMemo(() => {
    if (!oppositeTrain) return [];
    return oppositeTrain.stations.map((st, i) => {
      const arrMin = parseToMinutes(st.arrival);
      const depMin = parseToMinutes(st.departure);
      const effectiveMin = arrMin !== null ? arrMin : depMin;
      const coords = getStationCoords(st.name);
      return {
        ...st,
        idx: i,
        arrMin,
        depMin,
        effectiveMin,
        coords,
        km: st.km !== undefined ? st.km : 0
      };
    });
  }, [oppositeTrain]);

  const intermediateStationsMap = useMemo(() => {
    if (!train || scheduleData.length < 2) return {};
    const stoppingNormalized = new Set(
      train.stations.map((s) => normalizeStationName(s.name.split('(')[0]))
    );

    const result = {};

    for (let i = 0; i < scheduleData.length - 1; i++) {
      const st1 = scheduleData[i];
      const st2 = scheduleData[i + 1];
      const c1 = st1.coords;
      const c2 = st2.coords;
      if (!c1 || !c2) continue;

      const inter = [];
      const kmStart = st1.km || 0;
      const kmEnd = st2.km || kmStart + 25;

      for (const [key, s] of Object.entries(allStationsData)) {
        const sNorm = normalizeStationName(s.nameBn);
        if (stoppingNormalized.has(sNorm)) continue;

        if (calculateDistance(s.lat, s.lng, c1[0], c1[1]) < 2.0) continue;
        if (calculateDistance(s.lat, s.lng, c2[0], c2[1]) < 2.0) continue;

        const seg = distToSegment([s.lat, s.lng], c1, c2);
        if (seg.crossDist < 3.0 && seg.projRatio > 0.08 && seg.projRatio < 0.92) {
          const approxKm = Math.round(kmStart + seg.projRatio * (kmEnd - kmStart));
          inter.push({
            nameBn: s.nameBn,
            nameEn: s.nameEn,
            lat: s.lat,
            lng: s.lng,
            ratio: seg.projRatio,
            approxKm
          });
        }
      }

      inter.sort((a, b) => a.ratio - b.ratio);
      if (inter.length > 0) {
        result[i] = inter;
      }
    }
    return result;
  }, [train, scheduleData]);

  const delayHistory = useMemo(() => {
    if (!train) return [];
    const days = [];
    const today = new Date(currentTime);

    for (let i = 6; i >= 0; i--) {
      const d = new Date(today);
      d.setDate(today.getDate() - i);
      const dayDate = `${toBn(d.getDate())}/${toBn(d.getMonth() + 1)}`;
      
      let del = Math.round(((train.id * 17 + i * 29) % 75) + 10);
      if (i === 0 && liveData?.delay !== undefined) {
        del = liveData.delay;
      }
      days.push({
        date: dayDate,
        dayName: ["রবি", "সোম", "মঙ্গল", "বুধ", "বৃহঃ", "শুক্র", "শনি"][d.getDay()],
        delayMinutes: del
      });
    }
    return days;
  }, [train, liveData, currentTime]);

  useEffect(() => {
    let watchId;
    if (isSharing && isTraveler && train && scheduleData.length > 0) {
      requestWakeLock();
      setShareStatusText('জিপিএস স্যাটেলাইটের সাথে সংযোগ স্থাপন হচ্ছে...');

      watchId = navigator.geolocation.watchPosition(
        (pos) => {
          const { latitude, longitude, speed, accuracy } = pos.coords;
          const currentTs = Date.now();

          // ১. জিপিএস অ্যাকুরেসি ফিল্টার (৭০ মিটারের বেশি ত্রুটিপূর্ণ হলে ফিল্টার)
          if (accuracy && accuracy > 70) {
            setShareStatusText(`জিপিএস সিগন্যাল দুর্বল (${Math.round(accuracy)}মি) - সঠিক সিগন্যালের অপেক্ষায়...`);
            return;
          }

          // ২. থ্রোটলিং (চলন্ত অবস্থায় কমপক্ষে ৩.৫ সেকেন্ড, স্টেশনে ৮ সেকেন্ড ব্যবধান)
          let currentSpeed = Math.round((speed || 0) * 3.6);
          if ((speed === null || speed === undefined || currentSpeed === 0) && lastGpsRef.current) {
            const elapsedSec = (currentTs - lastGpsRef.current.ts) / 1000;
            if (elapsedSec >= 3 && elapsedSec <= 30) {
              const distKm = calculateDistance(lastGpsRef.current.lat, lastGpsRef.current.lng, latitude, longitude);
              const calculatedSpeed = Math.round((distKm / elapsedSec) * 3600);
              if (calculatedSpeed >= 5 && calculatedSpeed <= 130) {
                currentSpeed = calculatedSpeed;
              }
            }
          }

          // লো-পাস এক্সপোনেনশিয়াল মুভিং অ্যাভারেজ (EMA) ফিল্টার (GPS জাম্প ও সিগন্যাল ফ্লিক ফ্লপ রোধ)
          if (currentSpeed < 3) {
            currentSpeed = 0;
          } else if (prevSpeedRef.current !== null && prevSpeedRef.current > 0) {
            currentSpeed = Math.round(prevSpeedRef.current * 0.35 + currentSpeed * 0.65);
          }
          prevSpeedRef.current = currentSpeed;

          const minIntervalMs = currentSpeed > 5 ? 3500 : 8000;
          if (currentTs - lastSentTsRef.current < minIntervalMs) {
            return; // থ্রোটল রেট-লিমিট সক্রিয়
          }

          // ৩. ট্রেনের শিডিউল টাইম উইন্ডো চেক (সর্বোচ্চ ৩.৫ ঘণ্টা লেট গ্রহণযোগ্য)
          const MAX_DELAY_TOLERANCE_MIN = 210; // ৩.৫ ঘণ্টা (২১০ মিনিট)
          const now = new Date();
          const currentMin = now.getHours() * 60 + now.getMinutes();
          const startMin = scheduleData[0].effectiveMin;
          const endMin = scheduleData[scheduleData.length - 1].effectiveMin;
          const isCrossDay = endMin < startMin;

          let isWithinTime = false;
          if (isCrossDay) {
            isWithinTime = (currentMin >= (startMin - 60) || currentMin <= (endMin + MAX_DELAY_TOLERANCE_MIN));
          } else {
            isWithinTime = (currentMin >= (startMin - 60) && currentMin <= (endMin + MAX_DELAY_TOLERANCE_MIN));
          }

          if (!isWithinTime) {
            setShareStatusText('⚠️ ট্রেনটি বর্তমানে চলাচলের সময়সূচীর বাইরে (অফলাইন)');
            return;
          }

          // ৪. রেলওয়ে ট্র্যাক করিডোর চেক (Snap-to-Rail Corridor Anti-Spoofing)
          const snapResult = snapToRailCorridor(latitude, longitude, railData);
          let minStationDist = Infinity;
          scheduleData.forEach((st) => {
            if (st.coords) {
              const d = calculateDistance(latitude, longitude, st.coords[0], st.coords[1]);
              if (d < minStationDist) minStationDist = d;
            }
          });

          const isOnRailTrack = snapResult.distanceKm <= 0.45 || minStationDist <= 0.6;
          if (!isOnRailTrack) {
            setShareStatusText('⚠️ আপনি রেললাইনের বাইরে আছেন (করিডোর সুরক্ষা সক্রিয়)');
            return;
          }

          // ৫. সঠিক সেগমেন্ট নির্ণয়
          let bestSegment = 0;
          let minErr = Infinity;
          let bestRatio = 0;
          for (let i = 0; i < scheduleData.length - 1; i++) {
            const c1 = scheduleData[i].coords;
            const c2 = scheduleData[i + 1].coords;
            if (c1 && c2) {
              const seg = distToSegment([latitude, longitude], c1, c2);
              const penalty = seg.projRatio <= 0 || seg.projRatio >= 1 ? 4 : 0;
              const err = seg.crossDist + penalty;
              if (err < minErr) {
                minErr = err;
                bestSegment = i;
                bestRatio = seg.projRatio;
              }
            }
          }

          // ৬. বিপরীত দিক যাচাই (Anti-Opposite Direction Check)
          const c1 = scheduleData[bestSegment]?.coords || [latitude, longitude];
          const c2 = scheduleData[bestSegment + 1]?.coords || c1;
          const routeBearing = calculateBearing(c1[0], c1[1], c2[0], c2[1]);

          let travelBearing = snapResult.bearing;
          if (lastGpsRef.current) {
            const distMoved = calculateDistance(lastGpsRef.current.lat, lastGpsRef.current.lng, latitude, longitude);
            if (distMoved >= 0.03) {
              travelBearing = calculateBearing(lastGpsRef.current.lat, lastGpsRef.current.lng, latitude, longitude);
              let diff = Math.abs(travelBearing - routeBearing);
              if (diff > 180) diff = 360 - diff;
              if (diff > 115 && currentSpeed > 15) {
                setShareStatusText('⚠️ ট্রেনের বিপরীত দিকে গতি শনাক্ত হয়েছে (ভুল ট্রেন সুরক্ষা)');
                return;
              }
            }
          }

          const alignedBearing = alignBearingToTravelDirection(
            snapResult.bearing,
            c1[0], c1[1],
            c2[0], c2[1]
          );

          lastGpsRef.current = { lat: latitude, lng: longitude, ts: currentTs };
          lastSentTsRef.current = currentTs;

          // ৭. স্টেশন লেগ ফ্র্যাকশন
          const kmStart = scheduleData[bestSegment]?.km || 0;
          const kmEnd = scheduleData[bestSegment + 1]?.km || kmStart + 30;
          const curKm = Math.round(kmStart + bestRatio * (kmEnd - kmStart));
          const legFraction = calculateLegFraction(curKm, kmStart, kmEnd);

          const isMoving = currentSpeed >= 5;
          setSharedPingsCount((prev) => prev + 1);

          if (isMoving) {
            setShareStatusText(`✓ ট্রেন চলছে (${toBn(currentSpeed)} কিমি/ঘ) • লাইভ সিঙ্ক সচল`);
          } else {
            setShareStatusText(`✓ ট্রেন স্টেশনে অবস্থান করছে • প্ল্যাটফর্ম লোকেশন সিঙ্ক`);
          }

          const finalLat = snapResult.point[0];
          const finalLng = snapResult.point[1];

          const locationData = {
            trainId: parseInt(trainId, 10),
            lat: finalLat,
            lng: finalLng,
            speed: currentSpeed,
            bearing: alignedBearing,
            index: bestSegment,
            legFraction,
            accuracy: Math.round(accuracy || 10),
            source: 'CROWD_VERIFIED'
          };

          socket.emit("send_location", locationData);

          fetch(`${API_URL}/train-location/update`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(locationData)
          }).catch((err) => console.error("Update Error:", err));
        },
        (err) => {
          console.error("GPS Error:", err);
          setShareStatusText('জিপিএস সিগন্যালে সমস্যা হয়েছে (অনুমতি চেক করুন)');
        },
        { enableHighAccuracy: true, timeout: 15000, maximumAge: 3000 }
      );
    } else {
      releaseWakeLock();
      prevSpeedRef.current = null;
    }

    return () => {
      if (watchId) navigator.geolocation.clearWatch(watchId);
      releaseWakeLock();
      prevSpeedRef.current = null;
    };
  }, [isSharing, isTraveler, trainId, train, scheduleData]);

  const activeState = useMemo(() => {
    return calculateTrainCorridorState({
      train,
      scheduleData,
      liveData,
      currentTime,
      railData
    });
  }, [train, scheduleData, liveData, currentTime, railData]);

  const oppositeState = useMemo(() => {
    if (!oppositeTrain || oppositeScheduleData.length === 0) return null;
    return calculateTrainCorridorState({
      train: oppositeTrain,
      scheduleData: oppositeScheduleData,
      liveData: oppositeLiveData,
      currentTime,
      railData
    });
  }, [oppositeTrain, oppositeScheduleData, oppositeLiveData, currentTime, railData]);

  // ট্রেনের ক্রসিং স্টেশন ও দূরত্ব গণনা (শুধুমাত্র যখন বিপরীত ট্রেনটি ৫ কিমি এর মধ্যে আসবে)
  const crossingInfo = useMemo(() => {
    if (!train || !oppositeTrain || !activeState?.isRunning || !oppositeState?.isRunning) {
      return null;
    }
    const distKm = calculateDistance(activeState.lat, activeState.lng, oppositeState.lat, oppositeState.lng);

    // অপ্রয়োজনীয় অ্যালার্ট বন্ধ রাখতে শুধুমাত্র ৫ কিমি বা তার কম দূরত্বে ক্রসিং অ্যালার্ট সক্রিয় হবে
    if (distKm > 5) {
      return null;
    }

    // দুই ট্রেনের মধ্যবর্তী ভৌগোলিক কেন্দ্রবিন্দু
    const midLat = (activeState.lat + oppositeState.lat) / 2;
    const midLng = (activeState.lng + oppositeState.lng) / 2;

    let closestStation = null;
    let minD = Infinity;

    for (const s of Object.values(allStationsData)) {
      const d = calculateDistance(midLat, midLng, s.lat, s.lng);
      if (d < minD) {
        minD = d;
        closestStation = s;
      }
    }

    return {
      distKm: Math.max(1, Math.round(distKm)),
      stationNameBn: closestStation ? closestStation.nameBn : 'নিকটবর্তী স্টেশন',
      oppositeTrainName: oppositeTrain.name.split('(')[0].trim(),
      oppositeTrainId: oppositeTrain.id
    };
  }, [train, oppositeTrain, activeState, oppositeState]);

  // স্টেশন অ্যালার্ম দূরত্ব ও রিং মনিটরিং (Inspired by BD Train Tracking StationAlarm)
  const alarmTargetCoords = useMemo(() => {
    if (!stationAlarm) return null;
    if (stationAlarm.coords && Array.isArray(stationAlarm.coords)) return stationAlarm.coords;
    if (!stationAlarm.stationName) return null;
    return getStationCoords(stationAlarm.stationName);
  }, [stationAlarm]);

  const distanceToAlarmStation = useMemo(() => {
    if (!alarmTargetCoords || !activeState?.lat || !activeState?.lng) return null;
    return calculateDistance(activeState.lat, activeState.lng, alarmTargetCoords[0], alarmTargetCoords[1]);
  }, [alarmTargetCoords, activeState?.lat, activeState?.lng]);

  useEffect(() => {
    if (!stationAlarm || distanceToAlarmStation === null) return;
    if (alarmDismissedRef.current) return;
    if (snoozeUntil && Date.now() < snoozeUntil) return;

    if (distanceToAlarmStation <= stationAlarm.leadDistanceKm) {
      setIsAlarmRinging(true);
      alarmAudioPlayer.startRinging();
      if ('vibrate' in navigator) {
        navigator.vibrate([400, 200, 400, 200, 600]);
      }
      if ('Notification' in window && Notification.permission === 'granted') {
        try {
          new Notification('⏰ স্টেশন অ্যালার্ম!', {
            body: `আপনি গন্তব্য স্টেশন ${stationAlarm.stationName}-এর সন্নিকটে এসে পড়েছেন! (দূরত্ব: প্রায় ${Math.round(distanceToAlarmStation)} কিমি)`,
            icon: '/favicon.png'
          });
        } catch (e) {}
      }
    }
  }, [distanceToAlarmStation, stationAlarm, snoozeUntil]);

  const handleSaveAlarm = (newAlarm) => {
    setStationAlarm(newAlarm);
    alarmDismissedRef.current = false;
    setSnoozeUntil(null);
    try {
      localStorage.setItem(`station_alarm_${trainId}`, JSON.stringify(newAlarm));
    } catch (e) {}
  };

  const handleCancelAlarm = () => {
    setStationAlarm(null);
    alarmDismissedRef.current = false;
    setSnoozeUntil(null);
    alarmAudioPlayer.stopRinging();
    setIsAlarmRinging(false);
    try {
      localStorage.removeItem(`station_alarm_${trainId}`);
    } catch (e) {}
  };

  const handleDismissRing = () => {
    alarmAudioPlayer.stopRinging();
    setIsAlarmRinging(false);
    alarmDismissedRef.current = true;
  };

  const handleSnoozeRing = () => {
    alarmAudioPlayer.stopRinging();
    setIsAlarmRinging(false);
    setSnoozeUntil(Date.now() + 5 * 60 * 1000);
  };

  const stats = useMemo(() => {
    if (!train || scheduleData.length === 0 || !activeState.isRunning) return null;

    const segIdx = activeState.segmentIndex;
    const currentSt = scheduleData[segIdx] || scheduleData[0];
    const nextSt = scheduleData[segIdx + 1] || currentSt;
    const lastSt = scheduleData[scheduleData.length - 1];

    const dNext = activeState.distToNextKm !== undefined
      ? activeState.distToNextKm
      : (nextSt.km !== undefined && activeState.currentKm !== undefined
          ? Math.max(0, Number((nextSt.km - activeState.currentKm).toFixed(1)))
          : (nextSt.coords ? calculateDistance(activeState.lat, activeState.lng, nextSt.coords[0], nextSt.coords[1]) : 0));

    const dDest = lastSt.km !== undefined && activeState.currentKm !== undefined
      ? Math.max(0, Number((lastSt.km - activeState.currentKm).toFixed(1)))
      : (lastSt.coords ? calculateDistance(activeState.lat, activeState.lng, lastSt.coords[0], lastSt.coords[1]) : 0);

    const nextArrivalMin = nextSt.arrMin !== null ? nextSt.arrMin : nextSt.depMin;
    const etaNext = nextArrivalMin !== null
      ? minutesToTime(nextArrivalMin + (activeState.delay || 0))
      : '--:--';

    const destArrivalMin = lastSt.arrMin !== null ? lastSt.arrMin : lastSt.depMin;
    const etaDest = destArrivalMin !== null
      ? minutesToTime(destArrivalMin + (activeState.delay || 0))
      : '--:--';

    let closestLandmark = null;
    let minLandmarkDist = Infinity;

    // ১. প্রথমে পরবর্তী স্টেশনের দূরত্ব যাচাই (যদি পরবর্তী স্টেশনের সন্নিকটে ২ কিমির মধ্যে থাকে)
    if (dNext !== null && dNext <= 2.0) {
      closestLandmark = {
        nameBn: nextSt.name.split('(')[0].trim(),
        dist: Number(dNext).toFixed(1),
        isArriving: dNext <= 0.6
      };
    } else {
      // ২. বর্তমান সেগমেন্টের মধ্যবর্তী ইন্টারমিডিয়েট স্টেশনগুলো পরীক্ষা
      const intermediates = intermediateStationsMap[segIdx] || [];
      intermediates.forEach((im) => {
        const d = calculateDistance(activeState.lat, activeState.lng, im.lat, im.lng);
        if (d < minLandmarkDist) {
          minLandmarkDist = d;
          closestLandmark = { nameBn: im.nameBn, dist: d.toFixed(1), isArriving: d <= 0.6 };
        }
      });

      // ৩. যদি ইন্টারমিডিয়েট স্টেশনের দূরত্ব ১০ কিমির বেশি হয়, সারা দেশের নিখুঁত স্টেশন ডেটাবেজ থেকে নিকটতম স্টেশন বের করা
      if (!closestLandmark || minLandmarkDist > 10) {
        for (const s of Object.values(allStationsData)) {
          if (!s.lat || !s.lng) continue;
          const d = calculateDistance(activeState.lat, activeState.lng, s.lat, s.lng);
          if (d < minLandmarkDist) {
            minLandmarkDist = d;
            closestLandmark = {
              nameBn: s.nameBn || s.nameEn,
              dist: d.toFixed(1),
              isArriving: d <= 0.6
            };
          }
        }
      }

      // ৪. নিরাপদ ব্যাকআপ
      if (!closestLandmark) {
        closestLandmark = {
          nameBn: currentSt.name.split('(')[0].trim(),
          dist: calculateDistance(activeState.lat, activeState.lng, currentSt.coords?.[0], currentSt.coords?.[1]).toFixed(1),
          isArriving: false
        };
      }
    }

    return {
      currentStName: currentSt.name.split('(')[0].trim(),
      nextStName: nextSt.name.split('(')[0].trim(),
      destName: lastSt.name.split('(')[0].trim(),
      distNext: dNext.toFixed(1),
      distDest: dDest.toFixed(1),
      etaNext,
      etaDest,
      closestLandmark,
      delayFormatted: formatDelaySimple(activeState.delay)
    };
  }, [train, scheduleData, activeState, intermediateStationsMap]);

  if (!train) {
    return (
      <div style={{ padding: '60px 20px', textAlign: 'center', minHeight: '100vh', background: '#f8fafc' }}>
        <h2 style={{ fontSize: '22px', fontWeight: '800', color: '#1e293b', marginBottom: '8px' }}>
          ট্রেনের তথ্য পাওয়া যায়নি
        </h2>
        <p style={{ color: '#64748b', fontSize: '15px', marginBottom: '24px' }}>
          অনুগ্রহ করে ট্রেনের সঠিক নম্বর বা নাম দিয়ে পুনরায় চেষ্টা করুন।
        </p>
        <Link to="/" style={{ background: '#006a4e', color: 'white', padding: '12px 24px', borderRadius: '12px', textDecoration: 'none', fontWeight: '700', fontSize: '15px' }}>
          হোমে ফিরে যান
        </Link>
      </div>
    );
  }

  const originName = train.stations[0].name.split('(')[0].trim();
  const destName = train.stations[train.stations.length - 1].name.split('(')[0].trim();
  const avgDelayVal = Math.round(delayHistory.reduce((acc, cur) => acc + cur.delayMinutes, 0) / 7);

  return (
    <div style={{ backgroundColor: '#f4f7f6', minHeight: '100vh', width: '100%', maxWidth: '100vw', overflowX: 'hidden', fontFamily: "'Hind Siliguri', system-ui, sans-serif", color: '#0f172a' }}>
      
      {/* গ্লোবাল সিএসএস ও কি-ফ্রেম অ্যানিমেশন */}
      <style>{`
        @keyframes spin {
          from { transform: rotate(0deg); }
          to { transform: rotate(360deg); }
        }
        @keyframes livePulse {
          0% { transform: scale(0.9); opacity: 0.9; }
          50% { transform: scale(1.6); opacity: 0.3; }
          100% { transform: scale(2.2); opacity: 0; }
        }
        /* লাইভ মোড: ডুয়াল রাডার রিং + গ্লোয়িং বীকন */
        @keyframes liveRadarPing {
          0% { transform: scale(0.9); opacity: 0.9; }
          50% { transform: scale(2.2); opacity: 0.35; }
          100% { transform: scale(3.2); opacity: 0; }
        }
        @keyframes liveBeaconGlow {
          0%, 100% { transform: scale(1); box-shadow: 0 0 6px #10b981, 0 0 14px rgba(16, 185, 129, 0.6); }
          50% { transform: scale(1.18); box-shadow: 0 0 10px #10b981, 0 0 22px rgba(16, 185, 129, 0.9); }
        }
        /* প্রেডিকশন মোড: ব্রিদিং অ্যাম্বার পালস */
        @keyframes predictedBreathe {
          0%, 100% { transform: scale(1); box-shadow: 0 0 6px #f59e0b, 0 0 12px rgba(245, 158, 11, 0.5); }
          50% { transform: scale(1.15); box-shadow: 0 0 12px #f59e0b, 0 0 20px rgba(245, 158, 11, 0.85); }
        }
        @keyframes predictedRing {
          0% { transform: scale(0.9); opacity: 0.8; }
          60% { transform: scale(2.2); opacity: 0.25; }
          100% { transform: scale(2.8); opacity: 0; }
        }
        /* শিডিউল মোড: ক্লক-টিক স্টেডি ব্লু পালস */
        @keyframes scheduleClockPulse {
          0%, 100% { transform: scale(1); box-shadow: 0 0 5px #0284c7; }
          50% { transform: scale(1.12); box-shadow: 0 0 10px #0284c7, 0 0 18px rgba(2, 132, 199, 0.6); }
        }
        @keyframes scheduleRing {
          0% { transform: scale(0.9); opacity: 0.7; }
          100% { transform: scale(2.4); opacity: 0; }
        }
        @keyframes rippleDot {
          0% { box-shadow: 0 0 0 0 rgba(0, 106, 78, 0.5); }
          70% { box-shadow: 0 0 0 10px rgba(0, 106, 78, 0); }
          100% { box-shadow: 0 0 0 0 rgba(0, 106, 78, 0); }
        }
        @keyframes pulseGlow {
          0% { box-shadow: 0 0 0 0 rgba(0, 106, 78, 0.6), 0 4px 10px rgba(0, 0, 0, 0.25); }
          70% { box-shadow: 0 0 0 8px rgba(0, 106, 78, 0), 0 4px 10px rgba(0, 0, 0, 0.25); }
          100% { box-shadow: 0 0 0 0 rgba(0, 106, 78, 0), 0 4px 10px rgba(0, 0, 0, 0.25); }
        }
        @keyframes btnGlowPulse {
          0%, 100% {
            box-shadow: 0 4px 14px rgba(0, 106, 78, 0.4), 0 0 0 0 rgba(0, 106, 78, 0.5);
            transform: scale(1);
          }
          50% {
            box-shadow: 0 6px 20px rgba(0, 106, 78, 0.6), 0 0 0 6px rgba(0, 106, 78, 0);
            transform: scale(1.02);
          }
        }
        .clean-card {
          background: #ffffff;
          border-radius: 20px;
          border: 1px solid #e5e9eb;
          box-shadow: 0 4px 20px rgba(0, 0, 0, 0.03);
        }
        .tab-button {
          flex: 1;
          padding: 13px 18px;
          font-size: 15px;
          font-weight: 800;
          border: none;
          background: transparent;
          color: #475569;
          border-radius: 14px;
          cursor: pointer;
          transition: all 0.25s ease;
          display: flex;
          align-items: center;
          justify-content: center;
          gap: 6px;
        }
        .tab-button.active {
          background: #006a4e;
          color: #ffffff;
          box-shadow: 0 4px 14px rgba(0, 106, 78, 0.25);
        }
        .tab-button:hover:not(.active) {
          background: #e2e8f0;
          color: #0f172a;
        }
        .station-tooltip {
          background: #ffffff !important;
          border: 1.5px solid #006a4e !important;
          color: #006a4e !important;
          border-radius: 8px !important;
          padding: 4px 10px !important;
          font-size: 13px !important;
          font-weight: 800 !important;
          box-shadow: 0 4px 12px rgba(0,0,0,0.12) !important;
        }
      `}</style>

      {/* =========================================================================
          টপ প্রিমিয়াম হেডার বার
      ========================================================================= */}
      <header style={{
        background: '#006a4e',
        color: '#ffffff',
        padding: '16px 20px',
        position: 'sticky',
        top: 0,
        zIndex: 1000,
        boxShadow: '0 4px 18px rgba(0, 106, 78, 0.2)'
      }}>
        <div style={{ maxWidth: '960px', margin: '0 auto', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
            <Link to="/" style={{ color: '#ffffff', display: 'flex', alignItems: 'center', textDecoration: 'none', padding: '4px', borderRadius: '8px' }}>
              <ArrowLeftIcon />
            </Link>
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <h1 style={{ margin: 0, fontSize: '19px', fontWeight: '800', letterSpacing: '-0.2px' }}>
                  {train.name.split('(')[0]}
                </h1>
                <span style={{ fontSize: '13px', background: 'rgba(255, 255, 255, 0.2)', padding: '2px 8px', borderRadius: '6px', fontWeight: '700' }}>
                  #{toBn(trainId)}
                </span>
              </div>
              <div style={{ fontSize: '13px', opacity: 0.9, marginTop: '2px' }}>
                {originName} থেকে {destName}
              </div>
            </div>
          </div>

          <button
            onClick={fetchLiveStatus}
            style={{
              background: 'rgba(255, 255, 255, 0.18)',
              border: 'none',
              color: '#ffffff',
              padding: '9px 14px',
              borderRadius: '12px',
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
              fontSize: '13px',
              fontWeight: '700',
              cursor: 'pointer'
            }}
          >
            <RefreshIcon spin={isRefreshing} />
            <span>{isRefreshing ? 'সিঙ্ক হচ্ছে...' : 'রিফ্রেশ'}</span>
          </button>
        </div>
      </header>

      {/* =========================================================================
          মূল পেজ কনটেন্ট
      ========================================================================= */}
      <main style={{ maxWidth: '960px', margin: '0 auto', padding: '16px 16px 50px' }}>

        {/* =========================================================================
            ১. লাইভ ম্যাপ (ইউজারের চাহিদামতো সবার উপরে স্থাপন করা হয়েছে)
        ========================================================================= */}
        <div className="clean-card" style={{ height: '380px', width: '100%', marginBottom: '18px', overflow: 'hidden', position: 'relative' }}>
          {/* ৩ডি ভিউ এক্সপেরিমেন্ট বাটন */}
          <button
            onClick={() => setShow3DView(true)}
            style={{
              position: 'absolute',
              top: '12px',
              right: '12px',
              zIndex: 1000,
              background: 'linear-gradient(135deg, #006a4e 0%, #065f46 100%)',
              color: '#ffffff',
              border: '1.5px solid rgba(255, 255, 255, 0.4)',
              borderRadius: '24px',
              padding: '7px 16px',
              fontSize: '12px',
              fontWeight: '800',
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
              boxShadow: '0 4px 16px rgba(0, 106, 78, 0.45)',
              cursor: 'pointer',
              backdropFilter: 'blur(8px)',
              transition: 'all 0.25s ease',
              animation: 'btnGlowPulse 2.8s infinite ease-in-out'
            }}
            title="বাস্তবসম্মত ৩ডি ট্রেন ভিউ দেখুন"
          >
            <span style={{ fontSize: '15px' }}>🚆</span>
            <span style={{ letterSpacing: '0.4px', fontWeight: '900' }}>3D ভিউ</span>
            <span style={{ background: '#ffffff', color: '#006a4e', fontSize: '9px', fontWeight: '900', padding: '1px 6px', borderRadius: '10px' }}>LIVE</span>
          </button>

          <MapContainer
            center={[activeState.lat, activeState.lng]}
            zoom={10}
            style={{ height: '100%', width: '100%' }}
          >
            <TileLayer url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png" />
            {/* ১. সম্পূর্ণ বাংলাদেশ রেল নেটওয়ার্ক: ডুয়েল-লেয়ার ট্রু-রেলওয়ে স্টাইলিং (সাদা কেসিং + স্টিল ট্র্যাক) */}
            {railData && railData.features && (
              <>
                <GeoJSON
                  data={railData}
                  style={() => ({
                    color: '#ffffff',
                    weight: 5.5,
                    opacity: 0.92,
                    lineCap: 'round',
                    lineJoin: 'round'
                  })}
                />
                <GeoJSON
                  data={railData}
                  style={() => ({
                    color: '#475569',
                    weight: 2.8,
                    opacity: 0.85,
                    lineCap: 'round',
                    lineJoin: 'round'
                  })}
                />
              </>
            )}

            {/* ২. ট্রেনের নির্দিষ্ট রুট হাইলাইট করিডোর (বিডি ট্রেন ট্র্যাকিং স্টাইলের ডুয়েল-লেয়ার এমেরাল্ড করিডোর) */}
            {scheduleData.length > 1 && (
              <>
                <Polyline
                  positions={scheduleData.filter((s) => s.coords).map((s) => s.coords)}
                  pathOptions={{
                    color: '#ffffff',
                    weight: 8,
                    opacity: 0.95,
                    lineCap: 'round',
                    lineJoin: 'round'
                  }}
                />
                <Polyline
                  positions={scheduleData.filter((s) => s.coords).map((s) => s.coords)}
                  pathOptions={{
                    color: '#006a4e',
                    weight: 4.5,
                    opacity: 1,
                    lineCap: 'round',
                    lineJoin: 'round'
                  }}
                />
              </>
            )}

            <MapCameraController
              center={[activeState.lat, activeState.lng]}
              isRunning={activeState.isRunning}
              scheduleData={scheduleData}
              onZoomChange={setMapZoom}
              showOtherTrains={showOtherTrains}
              onToggleOtherTrains={() => setShowOtherTrains(prev => !prev)}
              oppositeCoords={oppositeState && oppositeState.isRunning ? [oppositeState.lat, oppositeState.lng] : null}
              oppositeTrain={oppositeTrain}
            />

            {/* ৩. স্টপেজ স্টেশন মার্কার (বিডি ট্রেন ট্র্যাকিং আর্কিটেকচার অনুযায়ী আসন্ন স্টেশন টার্গেট রিং সহ) */}
            {scheduleData.map((st, i) => {
              if (!st.coords) return null;
              const isPassed = activeState.isRunning ? i < activeState.segmentIndex : false;
              const isNext = activeState.isRunning ? i === activeState.segmentIndex + 1 : false;
              const showTooltip = isNext || mapZoom >= 10;

              let markerHtml;
              let iconSize = [12, 12];
              let iconAnchor = [6, 6];

              if (isNext) {
                markerHtml = `
                  <div style="position: relative; width: 18px; height: 18px; display: flex; align-items: center; justify-content: center;">
                    <div style="position: absolute; inset: -4px; border-radius: 50%; background: rgba(220, 38, 38, 0.35); animation: liveRadarPing 1.6s infinite ease-out;"></div>
                    <div style="width: 16px; height: 16px; background: #dc2626; border: 3px solid #ffffff; border-radius: 50%; box-shadow: 0 0 10px rgba(220, 38, 38, 0.7); display: flex; align-items: center; justify-content: center;">
                      <div style="width: 4px; height: 4px; background: #ffffff; border-radius: 50%;"></div>
                    </div>
                  </div>
                `;
                iconSize = [18, 18];
                iconAnchor = [9, 9];
              } else if (isPassed) {
                markerHtml = `<div style="width: 10px; height: 10px; background: #94a3b8; border: 2px solid #ffffff; border-radius: 50%; box-shadow: 0 1px 4px rgba(0,0,0,0.25);"></div>`;
                iconSize = [10, 10];
                iconAnchor = [5, 5];
              } else {
                markerHtml = `<div style="width: 13px; height: 13px; background: #006a4e; border: 2.5px solid #ffffff; border-radius: 50%; box-shadow: 0 2px 6px rgba(0,0,0,0.3);"></div>`;
                iconSize = [13, 13];
                iconAnchor = [6.5, 6.5];
              }

              return (
                <Marker
                  key={i}
                  position={st.coords}
                  icon={L.divIcon({
                    html: markerHtml,
                    iconSize,
                    iconAnchor,
                    className: 'station-div-marker'
                  })}
                  zIndexOffset={isNext ? 500 : 200}
                >
                  <Tooltip permanent={showTooltip} direction="top" className="station-tooltip" offset={[0, isNext ? -12 : -8]}>
                    {st.name.split('(')[0]}
                  </Tooltip>
                </Marker>
              );
            })}

            {/* লাইভ ট্রেন পজিশন মার্কার (৬০fps স্মুথ ইন্টারপোলেশন, দিক ও ট্র্যাক অরিয়েন্টেশন সহ) */}
            {activeState.isRunning && (
              <SmoothTrainMarker
                targetLat={activeState.lat}
                targetLng={activeState.lng}
                bearing={activeState.bearing || 0}
                speed={activeState.speed || 0}
                mode={activeState.mode}
                trainName={train?.name || 'ট্রেন'}
              />
            )}

            {/* বিপরীত ট্রেনের লাইভ মার্কার (একই করিডোরে বিপরীত দিক থেকে আসা ট্রেন) */}
            {oppositeTrain && oppositeState && oppositeState.isRunning && (
              <OppositeTrainMarker
                targetLat={oppositeState.lat}
                targetLng={oppositeState.lng}
                bearing={oppositeState.bearing || 0}
                speed={oppositeState.speed || 0}
                trainId={oppositeTrain.id}
                trainName={oppositeTrain.name.split('(')[0].trim()}
                mode={oppositeState.mode}
                isOppositePair={true}
                onClick={() => {
                  const dist = calculateDistance(activeState.lat, activeState.lng, oppositeState.lat, oppositeState.lng);
                  setSelectedTrainPopup({
                    train: oppositeTrain,
                    state: oppositeState,
                    distanceKm: dist,
                    isOpposite: true
                  });
                }}
              />
            )}

            {/* নেটওয়ার্কের অন্যান্য সচল ট্রেন মার্কার (টগল অন থাকলে) */}
            {showOtherTrains && allActiveTrains.map((at) => {
              const tId = Number(at.trainId);
              if (tId === Number(trainId) || (oppositeTrain && tId === Number(oppositeTrain.id))) return null;
              if (!at.lat || !at.lng || isNaN(at.lat) || isNaN(at.lng)) return null;
              const matchedTrain = trains.find(t => t.id === tId);
              if (!matchedTrain) return null;

              return (
                <OppositeTrainMarker
                  key={tId}
                  targetLat={Number(at.lat)}
                  targetLng={Number(at.lng)}
                  bearing={Number(at.bearing) || 0}
                  speed={Number(at.speed) || 0}
                  trainId={tId}
                  trainName={matchedTrain.name.split('(')[0].trim()}
                  mode={at.mode || 'LIVE'}
                  isOppositePair={false}
                  onClick={() => {
                    const dist = calculateDistance(activeState.lat, activeState.lng, Number(at.lat), Number(at.lng));
                    setSelectedTrainPopup({
                      train: matchedTrain,
                      state: at,
                      distanceKm: dist,
                      isOpposite: false
                    });
                  }}
                />
              );
            })}
          </MapContainer>

          {/* সিলেক্ট করা ট্রেনের পপআপ কার্ড (BD Train Tracking showTrainPopup স্টাইলে) */}
          {selectedTrainPopup && (
            <TrainPopupCard
              train={selectedTrainPopup.train}
              trainState={selectedTrainPopup.state}
              distanceFromUserTrainKm={selectedTrainPopup.distanceKm}
              isOpposite={selectedTrainPopup.isOpposite}
              onClose={() => setSelectedTrainPopup(null)}
            />
          )}
        </div>

        {/* =========================================================================
            ক্রসিং অ্যালার্ট ব্যানার (বিপরীত ট্রেনের সাথে সম্ভাব্য ক্রসিং স্টেশন)
        ========================================================================= */}
        {crossingInfo && (
          <div style={{
            background: 'linear-gradient(135deg, #fff7ed, #ffedd5)',
            border: '1.5px solid #fdba74',
            borderRadius: '16px',
            padding: '14px 18px',
            marginBottom: '18px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: '12px',
            boxShadow: '0 4px 16px rgba(234, 88, 12, 0.12)'
          }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
              <div style={{
                width: '42px',
                height: '42px',
                borderRadius: '50%',
                background: '#ea580c',
                color: '#ffffff',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                fontSize: '20px',
                flexShrink: 0,
                boxShadow: '0 4px 10px rgba(234, 88, 12, 0.35)'
              }}>
                🔄
              </div>
              <div>
                <div style={{ fontSize: '14.5px', fontWeight: '900', color: '#9a3412', display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <span>সম্ভাব্য ট্রেন ক্রসিং:</span>
                  <span style={{ background: '#ea580c', color: '#ffffff', padding: '1px 8px', borderRadius: '6px', fontSize: '13px' }}>
                    {crossingInfo.stationNameBn} স্টেশন
                  </span>
                </div>
                <div style={{ fontSize: '13px', color: '#c2410c', marginTop: '3px', fontWeight: '600' }}>
                  বিপরীত অভিমুখের ট্রেন <strong>{crossingInfo.oppositeTrainName} ({toBn(crossingInfo.oppositeTrainId)})</strong> আপনার ট্রেন থেকে প্রায় <strong>{toBn(crossingInfo.distKm)} কিমি</strong> দূরে আছে।
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                const dist = calculateDistance(activeState.lat, activeState.lng, oppositeState.lat, oppositeState.lng);
                setSelectedTrainPopup({
                  train: oppositeTrain,
                  state: oppositeState,
                  distanceKm: dist,
                  isOpposite: true
                });
              }}
              style={{
                background: '#ea580c',
                color: '#ffffff',
                border: 'none',
                borderRadius: '10px',
                padding: '8px 16px',
                fontSize: '13px',
                fontWeight: '800',
                cursor: 'pointer',
                boxShadow: '0 2px 8px rgba(234, 88, 12, 0.25)',
                display: 'flex',
                alignItems: 'center',
                gap: '6px'
              }}
            >
              <span>ম্যাপে দেখুন</span>
              <span>🔍</span>
            </button>
          </div>
        )}

        {/* =========================================================================
            ২. বর্তমান অবস্থান ও পরবর্তী স্টেশন কার্ড (ম্যাপের ঠিক নিচে)
        ========================================================================= */}
        {activeState.isRunning ? (
          <div className="clean-card" style={{ padding: '24px 22px', marginBottom: '18px', borderTop: '5px solid #006a4e' }}>
            
            {/* স্ট্যাটাস ও লেট ব্যাজ */}
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px', marginBottom: '16px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
                {/* ৩ স্তরের ট্র্যাকিং মোড ব্যাজ (LIVE / PREDICTED / SCHEDULED) */}
                {(() => {
                  const mode = activeState.mode;
                  const isLive = mode === 'LIVE';
                  const isPredicted = mode === 'PREDICTED';

                  const badgeConfig = isLive ? {
                    title: 'লাইভ মোড (LIVE)',
                    sub: 'রিয়েল-টাইম জিপিএস',
                    bg: '#ecfdf5',
                    border: '#a7f3d0',
                    color: '#065f46',
                    dot: '#10b981',
                    coreAnim: 'liveBeaconGlow 1.4s infinite ease-in-out',
                    ringAnim: 'liveRadarPing 1.4s infinite ease-out',
                    shadow: '0 2px 10px rgba(16, 185, 129, 0.22)'
                  } : isPredicted ? {
                    title: 'প্রেডিকশন মোড (PREDICTED)',
                    sub: 'সম্ভাব্য হিসাব',
                    bg: '#fffbeb',
                    border: '#fde68a',
                    color: '#92400e',
                    dot: '#f59e0b',
                    coreAnim: 'predictedBreathe 2s infinite ease-in-out',
                    ringAnim: 'predictedRing 2s infinite ease-out',
                    shadow: '0 2px 10px rgba(245, 158, 11, 0.22)'
                  } : {
                    title: 'শিডিউল মোড (SCHEDULED)',
                    sub: 'অফিসিয়াল সময়সূচী',
                    bg: '#f0f9ff',
                    border: '#bae6fd',
                    color: '#0369a1',
                    dot: '#0284c7',
                    coreAnim: 'scheduleClockPulse 2.4s infinite ease-in-out',
                    ringAnim: 'scheduleRing 2.4s infinite ease-out',
                    shadow: '0 2px 10px rgba(2, 132, 199, 0.22)'
                  };

                  return (
                    <div style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '8px',
                      background: badgeConfig.bg,
                      border: `1.5px solid ${badgeConfig.border}`,
                      color: badgeConfig.color,
                      padding: '6px 14px',
                      borderRadius: '24px',
                      fontSize: '13px',
                      fontWeight: '800',
                      boxShadow: badgeConfig.shadow,
                      transition: 'all 0.3s ease'
                    }}>
                      {/* ডুয়াল পালসিং রাডার ডট */}
                      <div style={{ position: 'relative', width: '12px', height: '12px', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                        <span style={{
                          position: 'absolute',
                          width: '10px',
                          height: '10px',
                          borderRadius: '50%',
                          background: badgeConfig.dot,
                          animation: badgeConfig.ringAnim,
                          pointerEvents: 'none'
                        }} />
                        <span style={{
                          position: 'relative',
                          width: '8px',
                          height: '8px',
                          borderRadius: '50%',
                          background: badgeConfig.dot,
                          animation: badgeConfig.coreAnim
                        }} />
                      </div>

                      {/* মোড আইকন */}
                      {isLive ? (
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" style={{ flexShrink: 0 }}>
                          <path d="M4.9 19.1C1 15.2 1 8.8 4.9 4.9" />
                          <path d="M7.8 16.2c-2.3-2.3-2.3-6.1 0-8.5" />
                          <circle cx="12" cy="12" r="2" fill="currentColor" />
                          <path d="M16.2 7.8c2.3 2.3 2.3 6.1 0 8.5" />
                          <path d="M19.1 4.9C23 8.8 23 15.2 19.1 19.1" />
                        </svg>
                      ) : isPredicted ? (
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" style={{ flexShrink: 0 }}>
                          <polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2" />
                        </svg>
                      ) : (
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" style={{ flexShrink: 0 }}>
                          <rect x="3" y="4" width="18" height="18" rx="2" ry="2" />
                          <line x1="16" y1="2" x2="16" y2="6" />
                          <line x1="8" y1="2" x2="8" y2="6" />
                          <line x1="3" y1="10" x2="21" y2="10" />
                        </svg>
                      )}

                      <span>{badgeConfig.title}</span>
                    </div>
                  );
                })()}

                {activeState.lastSeen !== null && activeState.lastSeen !== undefined && (
                  <span style={{ fontSize: '13px', color: '#64748b', fontWeight: '600' }}>
                    • {activeState.lastSeen === 0 ? 'এইমাত্র আপডেট' : `${toBn(activeState.lastSeen)} মিনিট আগে`}
                  </span>
                )}
              </div>

              {/* লেট ব্যাজ */}
              <div style={{
                background: activeState.delay > 5 ? '#fef2f2' : '#f0fdf4',
                color: activeState.delay > 5 ? '#dc2626' : '#16a34a',
                border: `1px solid ${activeState.delay > 5 ? '#fecaca' : '#bbf7d0'}`,
                padding: '7px 16px',
                borderRadius: '12px',
                fontSize: '15px',
                fontWeight: '800'
              }}>
                {stats?.delayFormatted}
              </div>
            </div>

            {/* ৩ স্তরের ট্র্যাকিং মোড নোটিফিকেশন বার */}
            {(() => {
              const mode = activeState.mode;
              const isLive = mode === 'LIVE';
              const isPredicted = mode === 'PREDICTED';

              const boxStyle = isLive ? {
                background: 'linear-gradient(135deg, #f0fdf4 0%, #ecfdf5 100%)',
                border: '1px solid #a7f3d0',
                borderLeft: '5px solid #10b981',
                color: '#065f46',
                boxShadow: '0 2px 8px rgba(16, 185, 129, 0.08)'
              } : isPredicted ? {
                background: 'linear-gradient(135deg, #fffbeb 0%, #fef3c7 100%)',
                border: '1px solid #fde68a',
                borderLeft: '5px solid #f59e0b',
                color: '#92400e',
                boxShadow: '0 2px 8px rgba(245, 158, 11, 0.08)'
              } : {
                background: 'linear-gradient(135deg, #f0f9ff 0%, #e0f2fe 100%)',
                border: '1px solid #bae6fd',
                borderLeft: '5px solid #0284c7',
                color: '#0369a1',
                boxShadow: '0 2px 8px rgba(2, 132, 199, 0.08)'
              };

              return (
                <div style={{
                  padding: '12px 16px',
                  borderRadius: '14px',
                  marginBottom: '16px',
                  fontSize: '13.5px',
                  lineHeight: '1.6',
                  display: 'flex',
                  alignItems: 'flex-start',
                  gap: '10px',
                  ...boxStyle
                }}>
                  <div style={{ marginTop: '2px', flexShrink: 0 }}>
                    {isLive && (
                      <span style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        width: '20px',
                        height: '20px',
                        borderRadius: '50%',
                        background: '#10b981',
                        color: '#ffffff',
                        fontSize: '11px',
                        fontWeight: '900'
                      }}>✓</span>
                    )}
                    {isPredicted && (
                      <span style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        width: '20px',
                        height: '20px',
                        borderRadius: '50%',
                        background: '#f59e0b',
                        color: '#ffffff',
                        fontSize: '11px',
                        fontWeight: '900'
                      }}>⚡</span>
                    )}
                    {!isLive && !isPredicted && (
                      <span style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        width: '20px',
                        height: '20px',
                        borderRadius: '50%',
                        background: '#0284c7',
                        color: '#ffffff',
                        fontSize: '11px',
                        fontWeight: '900'
                      }}>📅</span>
                    )}
                  </div>
                  <div>
                    {isLive && (
                      <span>এই ট্রেনটির <b>সরাসরি লাইভ জিপিএস (Live GPS)</b> লোকেশন সচল রয়েছে। সহযাত্রী বা ট্র্যাকার থেকে প্রতি মুহূর্তে আসল লোকেশন আপডেট হচ্ছে।</span>
                    )}
                    {isPredicted && (
                      <span>ট্রেনটির লাইভ লোকেশন কিছুক্ষণ আগে আপডেট হয়েছিল। বর্তমান গতিবেগ ও অতিবাহিত সময় মিলিয়ে <b>স্মার্ট প্রেডিকশন (Predicted Mode)</b> দ্বারা সম্ভাব্য অবস্থান হিসাব করা হচ্ছে।</span>
                    )}
                    {!isLive && !isPredicted && (
                      <span>ট্রেনটির সাম্প্রতিক কোনো লাইভ জিপিএস পাওয়া যায়নি, তাই বাংলাদেশ রেলওয়ের <b>অফিশিয়াল সময়সূচী (Schedule Mode)</b> অনুযায়ী সম্ভাব্য অবস্থান দেখানো হচ্ছে।</span>
                    )}
                  </div>
                </div>
              );
            })()}

            {/* Clean Non-Intrusive 320x50 Banner Below Status Box */}
            <AdsterraAd type="banner-320x50" style={{ margin: '10px auto 14px' }} />

            {/* পরবর্তী স্টেশন বড় হেডিং */}
            <div style={{ marginBottom: '14px' }}>
              <div style={{ fontSize: '14px', color: '#64748b', fontWeight: '600', marginBottom: '2px' }}>
                পরবর্তী স্টেশন
              </div>
              <div style={{ display: 'flex', alignItems: 'baseline', flexWrap: 'wrap', gap: '10px' }}>
                <span style={{ fontSize: '26px', fontWeight: '900', color: '#006a4e' }}>
                  {stats?.nextStName}
                </span>
                <span style={{ fontSize: '16px', fontWeight: '700', color: '#475569' }}>
                  ({toBn(stats?.distNext)} কিমি বাকি)
                </span>
                <span style={{ fontSize: '16px', fontWeight: '800', color: '#0284c7' }}>
                  • গতি {toBn(activeState.speed)} কিমি/ঘণ্টা
                </span>
              </div>
            </div>

            {/* নিকটবর্তী ল্যান্ডমার্ক */}
            {stats?.closestLandmark && (
              <div style={{
                padding: '12px 16px',
                background: '#f8fafc',
                borderRadius: '14px',
                border: '1px solid #e2e8f0',
                display: 'flex',
                alignItems: 'center',
                gap: '10px',
                fontSize: '14px',
                color: '#334155',
                marginBottom: '18px'
              }}>
                <div style={{ color: '#006a4e' }}><LocationPinIcon /></div>
                <span>
                  {stats.closestLandmark.isArriving ? (
                    <>বর্তমান অবস্থান: <b>{stats.closestLandmark.nameBn}</b> স্টেশনে প্রবেশ করছে / প্ল্যাটফর্মের সন্নিকটে ({toBn(stats.closestLandmark.dist)} কিমি)</>
                  ) : (
                    <>বর্তমান অবস্থান: <b>{stats.closestLandmark.nameBn}</b> স্টেশনের কাছাকাছি ({toBn(stats.closestLandmark.dist)} কিমি দূরে)</>
                  )}
                </span>
              </div>
            )}

            {/* স্টপ-টু-স্টপ ইন্টারমিডিয়েট লেগ প্রগ্রেস বার (BD Train Tracking Inspired) */}
            {stats?.currentStName && stats?.nextStName && stats.currentStName !== stats.nextStName && (
              <div style={{
                margin: '0 0 16px',
                padding: '14px 16px',
                background: '#f8fafc',
                borderRadius: '14px',
                border: '1px solid #e2e8f0'
              }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '13px', fontWeight: '700', color: '#475569', marginBottom: '8px' }}>
                  <span style={{ color: '#006a4e' }}>🚉 {stats.currentStName}</span>
                  <span style={{ color: '#006a4e', fontWeight: '800', background: '#dcfce7', padding: '3px 10px', borderRadius: '10px' }}>
                    {toBn(Math.round((activeState.legFraction || 0) * 100))}% ধাপ অতিক্রম
                  </span>
                  <span style={{ color: '#0284c7' }}>🚉 {stats.nextStName}</span>
                </div>
                <div style={{ position: 'relative', width: '100%', height: '8px', background: '#e2e8f0', borderRadius: '4px', overflow: 'hidden' }}>
                  <div style={{
                    width: `${Math.min(100, Math.max(0, Math.round((activeState.legFraction || 0) * 100)))}%`,
                    height: '100%',
                    background: 'linear-gradient(90deg, #0284c7, #006a4e)',
                    borderRadius: '4px',
                    transition: 'width 0.4s ease-out'
                  }}></div>
                </div>
              </div>
            )}

            {/* যাত্রার অগ্রগতি বার */}
            <div style={{ marginBottom: '18px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '14px', fontWeight: '700', color: '#475569', marginBottom: '8px' }}>
                <span>যাত্রার অগ্রগতি ({toBn(activeState.currentKm)} / {toBn(activeState.totalKm)} কিমি)</span>
                <span style={{ color: '#006a4e', fontWeight: '800', fontSize: '15px' }}>{toBn(activeState.progressPct)}% সম্পন্ন</span>
              </div>
              <div style={{ width: '100%', height: '10px', background: '#e2e8f0', borderRadius: '6px', overflow: 'hidden' }}>
                <div style={{
                  width: `${activeState.progressPct}%`,
                  height: '100%',
                  background: 'linear-gradient(90deg, #10b981, #006a4e)',
                  borderRadius: '6px',
                  transition: 'width 0.8s ease'
                }}></div>
              </div>
            </div>

            {/* ইটিএ বক্স */}
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '14px' }}>
              <div style={{ background: '#f0fdf4', padding: '16px', borderRadius: '16px', border: '1px solid #dcfce7' }}>
                <div style={{ fontSize: '13px', color: '#166534', fontWeight: '700' }}>
                  {stats?.nextStName} স্টেশনে পৌঁছাবে
                </div>
                <div style={{ fontSize: '20px', fontWeight: '900', color: '#14532d', marginTop: '4px', display: 'flex', alignItems: 'center', gap: '6px' }}>
                  <ClockIcon /> {stats?.etaNext}
                </div>
              </div>

              <div style={{ background: '#f0f9ff', padding: '16px', borderRadius: '16px', border: '1px solid #e0f2fe' }}>
                <div style={{ fontSize: '13px', color: '#0369a1', fontWeight: '700' }}>
                  গন্তব্য {stats?.destName} পৌঁছাবে
                </div>
                <div style={{ fontSize: '20px', fontWeight: '900', color: '#0c4a6e', marginTop: '4px', display: 'flex', alignItems: 'center', gap: '6px' }}>
                  <ClockIcon /> {stats?.etaDest}
                </div>
              </div>
            </div>

          </div>
        ) : (
          <div className="clean-card" style={{ padding: '36px 20px', textAlign: 'center', marginBottom: '18px' }}>
            <h2 style={{ margin: '0 0 8px', fontSize: '20px', fontWeight: '800', color: '#1e293b' }}>
              ট্রেনটি বর্তমানে রুটে চলাচল করছে না
            </h2>
            <p style={{ margin: '0 auto', maxWidth: '520px', fontSize: '15px', color: '#64748b', lineHeight: '1.6' }}>
              আজ এই ট্রেনের সাপ্তাহিক ছুটি হতে পারে (বন্ধের দিন: {train.offDay}) অথবা ট্রেনটি এখনো যাত্রা শুরু করেনি বা আজকের যাত্রা সম্পন্ন করেছে।
            </p>
          </div>
        )}

        {/* =========================================================================
            যাত্রী লোকেশন শেয়ার কার্ড
        ========================================================================= */}
        <div style={{ marginBottom: '18px' }}>
          {isTraveler === true ? (
            <div style={{
              background: isSharing ? '#f0fdf4' : '#fffbeb',
              padding: '16px 20px',
              borderRadius: '16px',
              border: `1px solid ${isSharing ? '#86efac' : '#fde68a'}`,
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              flexWrap: 'wrap',
              gap: '12px'
            }}>
              <div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  {isSharing && (
                    <span style={{ width: '10px', height: '10px', borderRadius: '50%', background: '#16a34a', animation: 'liveBeaconGlow 1.4s infinite ease-in-out' }}></span>
                  )}
                  <span style={{ fontSize: '16px', fontWeight: '800', color: '#0f172a' }}>
                    {isSharing ? 'আপনার ফোনের লোকেশন লাইভ শেয়ার হচ্ছে' : 'লোকেশন শেয়ারিং বন্ধ আছে'}
                  </span>
                </div>
                <div style={{ fontSize: '14px', color: isSharing ? '#15803d' : '#b45309', marginTop: '3px', fontWeight: '600' }}>
                  {isSharing && shareStatusText ? shareStatusText : 'আপনার অবদানে ট্রেনের হাজারো সহযাত্রী সঠিক লাইভ অবস্থান জানতে পারছেন।'}
                </div>
                {isSharing && sharedPingsCount > 0 && (
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginTop: '6px', fontSize: '12px', color: '#047857', fontWeight: '700', flexWrap: 'wrap' }}>
                    <span style={{ background: '#dcfce7', padding: '2px 8px', borderRadius: '6px' }}>
                      🏆 লাইভ ট্র্যাকার কন্ট্রিবিউটর • {toBn(sharedPingsCount)}টি সিঙ্ক সফল
                    </span>
                    <span style={{ background: '#e0f2fe', color: '#0369a1', padding: '2px 8px', borderRadius: '6px' }}>
                      ⚡ ওয়েক-লক অন
                    </span>
                  </div>
                )}
              </div>
              <button
                onClick={() => setIsSharing(!isSharing)}
                style={{
                  background: isSharing ? '#ef4444' : '#006a4e',
                  color: '#ffffff',
                  border: 'none',
                  padding: '10px 20px',
                  borderRadius: '12px',
                  fontSize: '14px',
                  fontWeight: '800',
                  cursor: 'pointer'
                }}
              >
                {isSharing ? 'শেয়ার বন্ধ করুন' : 'চালু করুন'}
              </button>
            </div>
          ) : !activeState.isRunning ? (
            <div style={{
              background: '#f8fafc',
              padding: '14px 20px',
              borderRadius: '16px',
              border: '1px solid #e2e8f0',
              display: 'flex',
              alignItems: 'center',
              gap: '12px'
            }}>
              <span style={{ fontSize: '20px' }}>
                {activeState.isTodayOff ? '🚫' : '🕒'}
              </span>
              <div>
                <div style={{ fontSize: '15px', fontWeight: '800', color: activeState.isTodayOff ? '#b91c1c' : '#334155' }}>
                  {activeState.isTodayOff
                    ? `আজ ${train.name.split('(')[0]} ট্রেনের সাপ্তাহিক বন্ধ (অফ ডে)`
                    : `${train.name.split('(')[0]} বর্তমানে অফলাইনে রয়েছে`}
                </div>
                <div style={{ fontSize: '13px', color: '#64748b', marginTop: '2px' }}>
                  {activeState.isTodayOff
                    ? 'আজ এই রুটে ট্রেনটির কোনো যাত্রা নেই।'
                    : `ট্রেনটির নির্ধারিত সময়সূচী অনুযায়ী যাত্রা শুরু হলে লাইভ ট্র্যাকিং ও লোকেশন শেয়ার সচল হবে।`}
                </div>
              </div>
            </div>
          ) : (
            <div style={{
              background: '#ffffff',
              padding: '16px 20px',
              borderRadius: '16px',
              border: '1px solid #e5e9eb',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              flexWrap: 'wrap',
              gap: '12px'
            }}>
              <div>
                <div style={{ fontSize: '15px', fontWeight: '800', color: '#1e293b' }}>
                  আপনি কি এই মুহূর্তে <b>{train.name.split('(')[0]}</b> ট্রেনে আছেন?
                </div>
                <div style={{ fontSize: '13px', color: '#64748b', marginTop: '2px' }}>
                  লোকেশন শেয়ার করে সহযাত্রীদের সঠিক তথ্য জানতে সাহায্য করুন।
                </div>
              </div>
              <div style={{ display: 'flex', gap: '10px' }}>
                <button
                  onClick={() => { setIsTraveler(true); setIsSharing(true); setShowModal(false); }}
                  style={{
                    background: '#006a4e',
                    color: '#ffffff',
                    border: 'none',
                    padding: '9px 18px',
                    borderRadius: '10px',
                    fontSize: '14px',
                    fontWeight: '800',
                    cursor: 'pointer'
                  }}
                >
                  হ্যাঁ, আছি
                </button>
                <button
                  onClick={() => { setIsTraveler(false); setShowModal(false); }}
                  style={{
                    background: '#f1f5f9',
                    color: '#475569',
                    border: 'none',
                    padding: '9px 16px',
                    borderRadius: '10px',
                    fontSize: '14px',
                    fontWeight: '700',
                    cursor: 'pointer'
                  }}
                >
                  না
                </button>
              </div>
            </div>
          )}
        </div>

        {/* =========================================================================
            স্টেশন গন্তব্য অ্যালার্ম বার (Station Wake-up Alarm Inspired by BD Train Tracking)
        ========================================================================= */}
        <div style={{
          background: stationAlarm ? 'linear-gradient(135deg, #ecfdf5 0%, #f0fdf4 100%)' : '#ffffff',
          border: stationAlarm ? '1.5px solid #10b981' : '1px solid #e2e8f0',
          borderRadius: '16px',
          padding: '14px 18px',
          marginBottom: '18px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: '12px',
          boxShadow: stationAlarm ? '0 4px 14px rgba(16, 185, 129, 0.12)' : '0 2px 6px rgba(0,0,0,0.03)'
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
            <div style={{
              width: '42px',
              height: '42px',
              borderRadius: '12px',
              background: stationAlarm ? '#d1fae5' : '#f1f5f9',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              fontSize: '20px',
              flexShrink: 0
            }}>
              ⏰
            </div>
            <div>
              <div style={{ fontSize: '15px', fontWeight: '800', color: '#0f172a' }}>
                {stationAlarm ? (
                  <span>
                    অ্যালার্ম সক্রিয়: <span style={{ color: '#006a4e' }}>{stationAlarm.stationName}</span> স্টেশনের {toBn(stationAlarm.leadDistanceKm)} কিমি পূর্বে বাজবে
                  </span>
                ) : (
                  'গন্তব্য স্টেশন ওয়েক-আপ অ্যালার্ম'
                )}
              </div>
              <div style={{ fontSize: '12px', color: '#64748b', marginTop: '2px' }}>
                {stationAlarm ? (
                  distanceToAlarmStation !== null ? (
                    <span>📍 স্টেশন দূরত্ব: প্রায় <b>{toBn(Math.round(distanceToAlarmStation))} কিমি</b> অবশিষ্ট</span>
                  ) : 'ট্রেন পজিশন ট্র্যাকিং সচল রয়েছে'
                ) : (
                  'ঘুমালেও গন্তব্য স্টেশন আসার পূর্বে শব্দ ও ভাইব্রেশনে সতর্কবার্তা পেতে অ্যালার্ম চালু করুন'
                )}
              </div>
            </div>
          </div>

          <div style={{ display: 'flex', gap: '8px' }}>
            <button
              onClick={() => setIsAlarmModalOpen(true)}
              style={{
                background: stationAlarm ? '#006a4e' : '#f1f5f9',
                color: stationAlarm ? '#ffffff' : '#334155',
                border: 'none',
                padding: '9px 16px',
                borderRadius: '10px',
                fontSize: '13px',
                fontWeight: '800',
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                gap: '6px',
                transition: 'all 0.2s ease'
              }}
            >
              <span>⏰</span>
              <span>{stationAlarm ? 'পরিবর্তন করুন' : 'অ্যালার্ম সেট করুন'}</span>
            </button>
          </div>
        </div>

        {/* =========================================================================
            ৩. মূল সেকশন ট্যাব: স্টেশনের তালিকা, বগি বিন্যাস ও লেট হিস্ট্রি
        ========================================================================= */}
        <div style={{
          background: '#e2e8f0',
          padding: '6px',
          borderRadius: '18px',
          display: 'flex',
          gap: '6px',
          marginBottom: '18px'
        }}>
          <button
            className={`tab-button ${activeTab === 'timeline' ? 'active' : ''}`}
            onClick={() => setActiveTab('timeline')}
          >
            স্টেশনের তালিকা
          </button>
          <button
            className={`tab-button ${activeTab === 'coach' ? 'active' : ''}`}
            onClick={() => setActiveTab('coach')}
          >
            বগি বিন্যাস 🚃
          </button>
          <button
            className={`tab-button ${activeTab === 'delay' ? 'active' : ''}`}
            onClick={() => setActiveTab('delay')}
          >
            লেট হিস্ট্রি ও ট্রেন তথ্য
          </button>
        </div>

        {/* =========================================================================
            ট্যাব ১: স্টেশনের তালিকা (Vertical Station Timeline)
        ========================================================================= */}
        {activeTab === 'timeline' && (
          <div className="clean-card" style={{ padding: '24px 20px', marginBottom: '20px' }}>
            <LineDiagramView
              train={train}
              scheduleData={scheduleData}
              activeState={activeState}
              intermediateStationsMap={intermediateStationsMap}
              stats={stats}
              crossingInfo={crossingInfo}
            />
          </div>
        )}

        {/* =========================================================================
            ট্যাব ২: বগি বিন্যাস ও প্ল্যাটফর্ম অবস্থান (Coach Position View)
        ========================================================================= */}
        {activeTab === 'coach' && (
          <div style={{ marginBottom: '20px' }}>
            <CoachPositionView train={train} profile={profile} />
          </div>
        )}
        {/* =========================================================================
            ট্যাব ২: লেট হিস্ট্রি ও ট্রেন-নির্দিষ্ট বিস্তারিত তথ্য (ইউনিক প্রতি ট্রেনের জন্য)
        ========================================================================= */}
        {activeTab === 'delay' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '18px', marginBottom: '20px' }}>
            
            {/* ৭ দিনের লেট হিস্ট্রি কার্ড */}
            <div className="clean-card" style={{ padding: '24px 20px' }}>
              <h3 style={{ margin: '0 0 4px', fontSize: '18px', fontWeight: '800', color: '#0f172a' }}>
                বিগত ৭ দিনের ট্রেন লেটের হিসাব
              </h3>
              <p style={{ margin: '0 0 20px', fontSize: '14px', color: '#64748b' }}>
                {train.name.split('(')[0]} ট্রেনটি সাধারণ সময়ে গড়ে কত মিনিট লেট করে তা দেখে ভ্রমণের পরিকল্পনা করুন।
              </p>

              {/* সামারি মেট্রিক্স */}
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '12px', marginBottom: '24px', textAlign: 'center' }}>
                <div style={{ background: '#f8fafc', padding: '14px', borderRadius: '14px', border: '1px solid #e2e8f0' }}>
                  <div style={{ fontSize: '13px', color: '#64748b', fontWeight: '600' }}>গড় বিলম্ব</div>
                  <div style={{ fontSize: '18px', fontWeight: '900', color: '#dc2626', marginTop: '4px' }}>
                    {formatMinutesHuman(avgDelayVal)}
                  </div>
                </div>

                <div style={{ background: '#f8fafc', padding: '14px', borderRadius: '14px', border: '1px solid #e2e8f0' }}>
                  <div style={{ fontSize: '13px', color: '#64748b', fontWeight: '600' }}>সর্বোচ্চ লেট</div>
                  <div style={{ fontSize: '18px', fontWeight: '900', color: '#b91c1c', marginTop: '4px' }}>
                    {formatMinutesHuman(Math.max(...delayHistory.map((d) => d.delayMinutes)))}
                  </div>
                </div>

                <div style={{ background: '#f8fafc', padding: '14px', borderRadius: '14px', border: '1px solid #e2e8f0' }}>
                  <div style={{ fontSize: '13px', color: '#64748b', fontWeight: '600' }}>সর্বনিম্ন</div>
                  <div style={{ fontSize: '18px', fontWeight: '900', color: '#16a34a', marginTop: '4px' }}>
                    {formatMinutesHuman(Math.min(...delayHistory.map((d) => d.delayMinutes)))}
                  </div>
                </div>
              </div>

              {/* বার চার্ট */}
              <div style={{ display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between', height: '160px', borderBottom: '2px solid #e2e8f0', paddingBottom: '4px' }}>
                {delayHistory.map((item, idx) => {
                  const maxVal = Math.max(...delayHistory.map((d) => d.delayMinutes), 60);
                  const heightPct = Math.min(100, Math.max(14, Math.round((item.delayMinutes / maxVal) * 100)));
                  const barColor = item.delayMinutes <= 15 ? '#16a34a' : (item.delayMinutes <= 45 ? '#f59e0b' : '#ef4444');

                  return (
                    <div key={idx} style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', height: '100%', justifyContent: 'flex-end', padding: '0 6px' }}>
                      <span style={{ fontSize: '12px', fontWeight: '800', color: barColor, marginBottom: '6px' }}>
                        {item.delayMinutes >= 60 ? formatDelay(item.delayMinutes, true).replace('+', '') : `${toBn(item.delayMinutes)}মি`}
                      </span>
                      <div
                        style={{
                          width: '80%',
                          maxWidth: '34px',
                          height: `${heightPct}%`,
                          background: barColor,
                          borderRadius: '8px 8px 0 0',
                          transition: 'height 0.6s ease'
                        }}
                      ></div>
                      <span style={{ fontSize: '13px', color: '#64748b', fontWeight: '700', marginTop: '8px' }}>
                        {item.date}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* ট্রেন-নির্দিষ্ট রুট পর্যালোচনা ও লেট বিশ্লেষণ কার্ড */}
            <div className="clean-card" style={{ padding: '24px 20px' }}>
              <h3 style={{ margin: '0 0 12px', fontSize: '18px', fontWeight: '800', color: '#0f172a' }}>
                {train.name.split('(')[0]} সময়নিষ্ঠতা ও রুট বিশ্লেষণ
              </h3>
              
              <div style={{ fontSize: '15px', color: '#334155', lineHeight: '1.75', marginBottom: '16px' }}>
                {profile ? (
                  profile.history
                ) : (
                  `${train.name.split('(')[0]} বাংলাদেশ রেলওয়ের ${originName} ও ${destName} সেকশনের গুরুত্বপূর্ণ ট্রেন। প্রতিদিন নির্ধারিত সময়সূচী অনুযায়ী ট্রেনটি যাত্রা করে শত শত যাত্রীকে গন্তব্যে পৌঁছে দেয়।`
                )}
              </div>

              {/* রুট গুরুত্ব ও নিয়মিত বিলম্বের কারণ */}
              <div style={{ background: '#f8fafc', padding: '16px', borderRadius: '16px', border: '1px solid #e2e8f0', marginBottom: '16px' }}>
                <div style={{ fontWeight: '800', fontSize: '16px', color: '#006a4e', marginBottom: '6px' }}>
                  এই ট্রেনের সম্ভাব্য বিলম্ব বা ক্রসিং বিশ্লেষণ:
                </div>
                <p style={{ margin: 0, fontSize: '14px', color: '#475569', lineHeight: '1.7' }}>
                  {profile && profile.importance ? profile.importance : `${originName} থেকে ${destName} পর্যন্ত মোট ${toBn(scheduleData.length)}টি স্টপেজে যাত্রী ওঠানামা করায় এবং সিঙ্গেল লাইন রেল ট্র্যাকে বিপরীতমুখী ট্রেনের ক্রসিংয়ের কারণে পিক আওয়ারে ট্রেনটি কিছুটা বিলম্বিত হতে পারে।`}
                  {' '}বিগত সপ্তাহের হিসাবে এই ট্রেনের গড় লেট প্রায় <b>{formatMinutesHuman(avgDelayVal)}</b>।
                </p>
              </div>

              {/* অন-বোর্ড সুবিধা ও ক্যাটারিং */}
              {profile && (profile.catering || profile.coaches) && (
                <div style={{ marginBottom: '16px' }}>
                  <div style={{ fontWeight: '800', fontSize: '16px', color: '#0f172a', marginBottom: '6px' }}>
                    বগির ধরন ও খাবার সুবিধা:
                  </div>
                  <p style={{ margin: 0, fontSize: '14px', color: '#475569', lineHeight: '1.7' }}>
                    {profile.coaches && `এই ট্রেনে ${profile.coaches.join(', ')} সুবিধা রয়েছে। `}
                    {profile.catering && profile.catering}
                  </p>
                </div>
              )}

              {/* ভ্রমণ টিপস */}
              {profile && profile.travelTips && (
                <div style={{ background: '#ecfdf5', padding: '16px', borderRadius: '16px', border: '1px solid #a7f3d0' }}>
                  <div style={{ fontWeight: '800', fontSize: '15px', color: '#065f46', marginBottom: '4px' }}>
                    অভিজ্ঞ ভ্রমণ পরামর্শ:
                  </div>
                  <p style={{ margin: 0, fontSize: '14px', color: '#047857', lineHeight: '1.7' }}>
                    {profile.travelTips}
                  </p>
                </div>
              )}
            </div>

          </div>
        )}

        {/* =========================================================================
            সাধারণ প্রশ্ন ও উত্তর (FAQ - AdSense Compliant & Simple Language)
        ========================================================================= */}
        <section className="clean-card" style={{ padding: '26px 22px' }}>
          <h3 style={{ margin: '0 0 6px', fontSize: '18px', fontWeight: '800', color: '#0f172a' }}>
            সাধারণ প্রশ্ন ও উত্তর (FAQ)
          </h3>
          <p style={{ margin: '0 0 20px', fontSize: '14px', color: '#64748b' }}>
            {train.name.split('(')[0]} ট্রেনের সময়সূচী ও চলাচল সম্পর্কিত প্রয়োজনীয় তথ্য
          </p>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
            <details style={{ background: '#f8fafc', padding: '14px 16px', borderRadius: '14px', border: '1px solid #e2e8f0' }} open>
              <summary style={{ fontWeight: '800', fontSize: '15px', color: '#1e293b', cursor: 'pointer' }}>
                {train.name.split('(')[0]} কখন ছাড়ে এবং পৌঁছায়?
              </summary>
              <p style={{ margin: '10px 0 0', fontSize: '14px', color: '#475569', lineHeight: '1.7' }}>
                ট্রেনটি {originName} থেকে {train.stations[0].departure} সময়ে ছাড়ে এবং {destName} স্টেশনে {train.stations[train.stations.length - 1].arrival} সময়ে পৌঁছায়। যাত্রাপথে ট্রেনটি মোট {toBn(scheduleData.length)}টি স্টেশনে থামে।
              </p>
            </details>

            <details style={{ background: '#f8fafc', padding: '14px 16px', borderRadius: '14px', border: '1px solid #e2e8f0' }}>
              <summary style={{ fontWeight: '800', fontSize: '15px', color: '#1e293b', cursor: 'pointer' }}>
                ট্রেনটির বন্ধের দিন (সাপ্তাহিক ছুটি) কোনটি?
              </summary>
              <p style={{ margin: '10px 0 0', fontSize: '14px', color: '#475569', lineHeight: '1.7' }}>
                বাংলাদেশ রেলওয়ের অফিসিয়াল সময় অনুযায়ী এই ট্রেনের সাপ্তাহিক ছুটির দিন হলো <b>{train.offDay}</b>। এই দিন ব্যতীত সপ্তাহের বাকি সব দিন ট্রেনটি নিয়মিত চলাচল করে।
              </p>
            </details>

            <details style={{ background: '#f8fafc', padding: '14px 16px', borderRadius: '14px', border: '1px solid #e2e8f0' }}>
              <summary style={{ fontWeight: '800', fontSize: '15px', color: '#1e293b', cursor: 'pointer' }}>
                ট্রেনটি আজ কয় মিনিট লেট করছে?
              </summary>
              <p style={{ margin: '10px 0 0', fontSize: '14px', color: '#475569', lineHeight: '1.7' }}>
                TrainKoi-এর লাইভ হিসাব অনুযায়ী ট্রেনটি বর্তমানে {stats?.delayFormatted}। ট্রেনের পরবর্তী স্টেশন {stats?.nextStName} এবং সেখানে পৌঁছানোর সম্ভাব্য সময় হলো {stats?.etaNext}।
              </p>
            </details>

            <details style={{ background: '#f8fafc', padding: '14px 16px', borderRadius: '14px', border: '1px solid #e2e8f0' }}>
              <summary style={{ fontWeight: '800', fontSize: '15px', color: '#1e293b', cursor: 'pointer' }}>
                ইন্টারনেট ছাড়া এসএমএসের মাধ্যমে কীভাবে ট্র্যাকিং করবেন?
              </summary>
              <p style={{ margin: '10px 0 0', fontSize: '14px', color: '#475569', lineHeight: '1.7' }}>
                যেকোনো মোবাইল থেকে মেসেজ অপশনে গিয়ে লিখুন <b>TR {toBn(trainId)}</b> এবং পাঠিয়ে দিন <b>১৬৩১৮</b> নম্বরে। ফিরতি মেসেজে ট্রেনের সর্বশেষ অবস্থান জানতে পারবেন।
              </p>
            </details>
          </div>
        </section>

      </main>

      {/* =========================================================================
          ভ্রমণ নিশ্চিতকরণ মোডাল
      ========================================================================= */}
      {showModal && (
        <div style={{
          position: 'fixed',
          inset: 0,
          background: 'rgba(15, 23, 42, 0.65)',
          zIndex: 9999,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          padding: '20px',
          backdropFilter: 'blur(3px)'
        }}>
          <div style={{
            background: '#ffffff',
            padding: '28px 24px',
            borderRadius: '24px',
            textAlign: 'center',
            maxWidth: '420px',
            width: '100%',
            boxShadow: '0 20px 40px rgba(0,0,0,0.2)'
          }}>
            <h3 style={{ margin: '0 0 10px', fontSize: '19px', fontWeight: '800', color: '#0f172a' }}>
              আপনি কি ট্রেনে ভ্রমণ করছেন?
            </h3>
            <p style={{ fontSize: '15px', color: '#64748b', lineHeight: '1.6', margin: '0 0 24px' }}>
              আপনি কি এই মুহূর্তে <b>{train.name.split('(')[0]}</b> ট্রেনে অবস্থান করছেন? আপনার ফোনের লোকেশন চালু করে সহযাত্রীদের সাহায্য করতে পারেন।
            </p>
            <div style={{ display: 'flex', gap: '12px' }}>
              <button
                onClick={() => {
                  setIsTraveler(true);
                  setIsSharing(true);
                  setShowModal(false);
                }}
                style={{
                  flex: 1,
                  background: '#006a4e',
                  color: '#ffffff',
                  border: 'none',
                  padding: '13px',
                  borderRadius: '12px',
                  fontWeight: '800',
                  fontSize: '15px',
                  cursor: 'pointer'
                }}
              >
                হ্যাঁ, শেয়ার করব
              </button>
              <button
                onClick={() => {
                  setIsTraveler(false);
                  setShowModal(false);
                }}
                style={{
                  flex: 1,
                  background: '#f1f5f9',
                  color: '#475569',
                  border: 'none',
                  padding: '13px',
                  borderRadius: '12px',
                  fontWeight: '700',
                  fontSize: '15px',
                  cursor: 'pointer'
                }}
              >
                না, শুধু দেখব
              </button>
            </div>
          </div>
        </div>
      )}
      {/* =========================================================================
          স্টেশন ওয়েক-আপ অ্যালার্ম মোডাল (Station Destination Wake-up Alarm)
      ========================================================================= */}
      <StationAlarmModal
        isOpen={isAlarmModalOpen}
        onClose={() => setIsAlarmModalOpen(false)}
        scheduleData={scheduleData}
        currentAlarm={stationAlarm}
        onSaveAlarm={handleSaveAlarm}
        onCancelAlarm={handleCancelAlarm}
        isRinging={isAlarmRinging}
        onDismissRing={handleDismissRing}
        onSnoozeRing={handleSnoozeRing}
        currentDistanceKm={distanceToAlarmStation}
      />

      {/* =========================================================================
          এক্সপেরিমেন্টাল ৩ডি জার্নি ভিউ (সম্পূর্ণ ফুলস্ক্রিন ও ইন্টারঅ্যাক্টিভ)
      ========================================================================= */}
      {show3DView && (
        <React.Suspense
          fallback={
            <div style={{ position: 'fixed', inset: 0, zIndex: 99999, background: '#0a0f1d', color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', flexDirection: 'column', gap: '14px' }}>
              <div style={{ fontSize: '36px', animation: 'bounce 1s infinite' }}>🚆</div>
              <div style={{ fontSize: '16px', fontWeight: '800' }}>3D ভিউ লোড হচ্ছে...</div>
            </div>
          }
        >
          <TrainJourney3D
            train={train}
            activeState={activeState}
            scheduleData={scheduleData}
            railData={railData}
            onClose={() => setShow3DView(false)}
          />
        </React.Suspense>
      )}
    </div>
  );
};

export default TrackingPage;
