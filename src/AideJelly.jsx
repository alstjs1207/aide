import React, { useLayoutEffect, useRef } from 'react'
import shell from '../assets/aide-shell.svg'
import './aideJelly.css'

function Eyes() {
  return (
    <g className="jelly-eyes">
      <defs>
        <radialGradient id="jelly-eye" cx=".56" cy=".54" r=".56">
          <stop stopColor="#030205" />
          <stop offset=".66" stopColor="#100c11" />
          <stop offset="1" stopColor="#443832" />
        </radialGradient>
        <g id="jelly-pupil">
          <ellipse rx="7" ry="13" fill="url(#jelly-eye)" />
          <ellipse cx="-2" cy="-8" rx="1.9" ry="2.6" fill="white" transform="rotate(32 -2 -8)" />
        </g>
      </defs>
      <use href="#jelly-pupil" x="41" y="85" />
      <use href="#jelly-pupil" x="66" y="88" />
    </g>
  )
}

function Mint() {
  return (
    <>
      <defs>
        <mask id="mint-glass" maskUnits="userSpaceOnUse" x="0" y="0" width="160" height="160">
          <path
            fill="white"
            style={{ filter: 'blur(1.6px)' }}
            d="M19 63Q19 36 49 25L61 21Q70 18 85 21L114 25Q141 30 141 56V94Q141 112 125 123L110 132Q101 137 86 136L49 132Q21 129 19 103Z"
          />
        </mask>
        <linearGradient id="mint-surface" x2=".08" y2=".6">
          <stop stopColor="#a3f991" />
          <stop offset=".35" stopColor="#47f4be" />
          <stop offset="1" stopColor="#07e4bd" />
        </linearGradient>
        <linearGradient id="mint-fill" gradientUnits="userSpaceOnUse" x1="0" y1="86" x2="6" y2="228">
          <stop stopColor="#00f4c4" />
          <stop offset=".24" stopColor="#00c6a9" />
          <stop offset=".48" stopColor="#1ce4af" />
          <stop offset=".80" stopColor="#02cfa7" />
          <stop offset="1" stopColor="#45f3b1" />
        </linearGradient>
      </defs>
      <g mask="url(#mint-glass)">
        <g className="mint-level">
          <g className="mint">
            <path fill="url(#mint-surface)" d="M9 108Q38 84 83 89C121 94 125 79 151 91V152H9Z" />
            <path
              fill="none"
              stroke="#dcffdc"
              strokeOpacity=".28"
              strokeWidth=".9"
              d="M15 103Q42 99 66 106T127 100M34 94Q55 95 75 102T134 93M44 113Q57 98 98 90M88 112Q100 101 131 92"
            />
            <path
              className="mint-wave"
              fill="url(#mint-fill)"
              stroke="#bcfff0"
              strokeWidth="1.2"
              d="M9 97 C36 106 54 119 83 113 Q102 109 119 107 Q138 100 151 83 L185 120 V248 H-25 V120 Z"
            />
            <g className="mint-bubbles" fill="#ffffff20" stroke="#afffdb" strokeWidth=".8">
              <circle cx="45" cy="120" r="2.1" />
              <circle cx="91" cy="119" r="1.6" />
              <circle cx="120" cy="114" r="1.5" />
            </g>
          </g>
        </g>
        <path
          className="mint-glint"
          fill="none"
          stroke="#ceffbf"
          strokeOpacity=".26"
          d="M28 121Q45 126 64 123T101 126Q117 126 127 117M70 134Q50 120 79 123T99 132"
        />
      </g>
    </>
  )
}

export default function AideJelly({ loading, phase }) {
  const size = phase ? 48 : 80
  const jelly = useRef(null)
  const working = phase && phase !== 'idle' && phase !== 'done'
  useLayoutEffect(() => {
    // A follow-up can arrive before the previous drink has drained.
    const el = jelly.current
    if (!working || !Number(getComputedStyle(el).getPropertyValue('--jelly-fill'))) return
    el.dataset.draining = ''
    const drain = el.getAnimations().find((a) => a.transitionProperty === '--jelly-fill')
    const resume = () => delete el.dataset.draining
    if (drain) drain.finished.then(resume, resume)
    else resume()
  }, [working])
  return (
    <svg
      ref={jelly}
      className={phase ? 'jelly chat-jelly' : loading ? 'jelly bouncing' : 'jelly'}
      data-phase={phase}
      aria-hidden="true"
      width={size}
      height={size}
      viewBox="0 0 160 160"
    >
      <defs>
        <radialGradient id="jelly-glow">
          <stop stopColor="#e79300" stopOpacity=".68" />
          <stop offset=".55" stopColor="#fbb326" stopOpacity=".44" />
          <stop offset="1" stopColor="#ffbc38" stopOpacity="0" />
        </radialGradient>
        <linearGradient id="jelly-edge" x2="0" y2="1">
          <stop stopColor="white" stopOpacity="0" />
          <stop offset=".32" stopColor="white" stopOpacity=".82" />
          <stop offset=".9" stopColor="#fffac2" stopOpacity=".68" />
          <stop offset="1" stopColor="white" stopOpacity="0" />
        </linearGradient>
      </defs>
      <g className="jelly-shadow">
        <ellipse cx="80" cy="145" rx="76" ry="15" fill="url(#jelly-glow)" />
        <path
          fill="none"
          stroke="#fffac6"
          strokeOpacity=".62"
          strokeWidth="1.5"
          style={{ filter: 'blur(1px)' }}
          d="M58 142L44 151M76 144L68 155M94 144L101 155M113 140L128 148"
        />
      </g>
      <g className="jelly-body">
        <image href={shell} width="160" height="160" />
        <Mint />
        {/* Reflections on the outer wall stay in front of the moving liquid. */}
        <path
          fill="#fffef4"
          opacity=".85"
          d="M18 46Q21 39 33 40Q68 42 95 52Q99 56 83 56L27 49Q20 48 18 46"
        />
        <path fill="#ffec77" opacity=".21" d="M109 53L148 41V96Q148 124 106 144Z" />
        <path
          fill="url(#jelly-edge)"
          style={{ filter: 'blur(1px)' }}
          d="M105 34Q112 54 108 141L103 141Q108 58 105 34"
        />
        <path fill="url(#jelly-edge)" d="M106 38Q109 56 106 139Q105 136 106 100Z" />
        <Eyes />
        {phase && (
          <path
            className="jelly-smile"
            d="M34 86q7-16 14 1M59 89q7-16 14 1"
            fill="none"
            stroke="#211910"
            strokeWidth="5"
            strokeLinecap="round"
          />
        )}
      </g>
    </svg>
  )
}
