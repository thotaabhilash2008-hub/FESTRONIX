import React from 'react';
import { Award, CircleCheck, Ticket } from 'lucide-react';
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

      <a
        href="https://festronix.com/passes"
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          justifyContent: 'center',
          gap: '10px',
          minHeight: '48px',
          padding: '0 24px',
          borderRadius: '12px',
          color: '#FFFFFF',
          background: 'linear-gradient(110deg, #2563EB, #4F46E5)',
          border: '1px solid rgba(191, 219, 254, 0.38)',
          boxShadow: '0 10px 28px rgba(37, 99, 235, 0.3)',
          fontSize: '1rem',
          fontWeight: 750,
          textDecoration: 'none',
        }}
      >
        <Ticket size={19} aria-hidden="true" />
        Find your pass
      </a>

      <a
        href="/certificate"
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          justifyContent: 'center',
          gap: '9px',
          minHeight: '44px',
          padding: '0 20px',
          borderRadius: '11px',
          color: '#BAE6FD',
          background: 'rgba(15, 23, 42, 0.86)',
          border: '1px solid rgba(56, 189, 248, 0.38)',
          fontSize: '0.92rem',
          fontWeight: 750,
          textDecoration: 'none',
        }}
      >
        <Award size={18} aria-hidden="true" />
        Find your certificate
      </a>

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
