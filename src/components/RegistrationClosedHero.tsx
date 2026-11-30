import React from 'react';
import { CircleCheck } from 'lucide-react';
import { Festronix3DTitle } from './Festronix3DTitle';

export const RegistrationClosedHero: React.FC = () => (
  <main
    className="public-site-shell"
    style={{
      position: 'relative',
      minHeight: '100vh',
      display: 'grid',
      placeItems: 'center',
      overflow: 'hidden',
      padding: '28px 20px',
      boxSizing: 'border-box',
      background: '#080C16',
      isolation: 'isolate',
    }}
  >
    <img
      src="/vce_campus_bg.jpg"
      alt="Vardhaman College of Engineering campus"
      aria-hidden="true"
      style={{
        position: 'absolute',
        inset: 0,
        zIndex: -2,
        width: '100%',
        height: '100%',
        objectFit: 'cover',
        filter: 'brightness(0.48) saturate(0.82)',
      }}
    />
    <div
      aria-hidden="true"
      style={{
        position: 'absolute',
        inset: 0,
        zIndex: -1,
        background: 'linear-gradient(180deg, rgba(5, 10, 20, 0.54), rgba(5, 10, 20, 0.78))',
      }}
    />

    <section
      aria-labelledby="registration-closed-title"
      style={{
        width: 'min(100%, 820px)',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        gap: 'clamp(18px, 3vh, 28px)',
        padding: 'clamp(24px, 5vw, 48px)',
        boxSizing: 'border-box',
        textAlign: 'center',
        borderRadius: '24px',
        border: '1px solid rgba(148, 163, 184, 0.24)',
        background: 'rgba(8, 14, 28, 0.74)',
        boxShadow: '0 24px 80px rgba(0, 0, 0, 0.4)',
        backdropFilter: 'blur(16px)',
      }}
    >
      <div style={{ width: 'min(100%, 620px)' }}>
        <Festronix3DTitle />
      </div>

      <div
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          gap: '9px',
          padding: '9px 15px',
          borderRadius: '999px',
          color: '#A7F3D0',
          background: 'rgba(16, 185, 129, 0.13)',
          border: '1px solid rgba(52, 211, 153, 0.4)',
          fontFamily: "'Space Grotesk', sans-serif",
          fontSize: '0.8rem',
          fontWeight: 800,
          letterSpacing: '0.1em',
          textTransform: 'uppercase',
        }}
      >
        <CircleCheck size={17} aria-hidden="true" />
        Festronix 2026
      </div>

      <div>
        <h1
          id="registration-closed-title"
          style={{
            margin: 0,
            color: '#F8FAFC',
            fontSize: 'clamp(2rem, 6vw, 4rem)',
            lineHeight: 1.08,
            fontWeight: 850,
            letterSpacing: '-0.045em',
          }}
        >
          Registrations are closed
        </h1>
        <p
          style={{
            maxWidth: '570px',
            margin: '16px auto 0',
            color: '#CBD5E1',
            fontSize: 'clamp(1rem, 2.2vw, 1.2rem)',
            lineHeight: 1.65,
          }}
        >
          Registration for Festronix is officially closed. Thank you for your interest.
        </p>
      </div>

      <div
        style={{
          width: 'min(100%, 560px)',
          padding: '16px 20px',
          boxSizing: 'border-box',
          borderRadius: '14px',
          background: 'rgba(15, 23, 42, 0.84)',
          border: '1px solid rgba(56, 189, 248, 0.32)',
        }}
      >
        <p style={{ margin: 0, color: '#BAE6FD', fontSize: '0.9rem', fontWeight: 700 }}>
          Registration queries
        </p>
        <p
          style={{
            margin: '9px 0 0',
            color: '#F8FAFC',
            fontSize: 'clamp(1rem, 2.8vw, 1.2rem)',
            fontWeight: 750,
            letterSpacing: '0.025em',
          }}
        >
          76709 47089 <span aria-hidden="true" style={{ color: '#64748B', padding: '0 8px' }}>·</span> 70933 15065
        </p>
      </div>
    </section>
  </main>
);

export default RegistrationClosedHero;
