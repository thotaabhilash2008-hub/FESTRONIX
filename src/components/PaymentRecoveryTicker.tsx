import React from 'react';
import { createPortal } from 'react-dom';

const NOTICE = 'Payment successful but registration still shows cancelled? Don’t pay again. We’ll verify your payment, complete your registration, and email your ticket within 24 hours. For any queries or problems related to registration, contact 76709 47089 or 70933 15065.';

export const PaymentRecoveryTicker: React.FC<{ className?: string }> = ({ className }) => {
  const isEventsPage = className?.includes('payment-recovery-ticker--events') ?? false;
  const ticker = (
    <div className={`payment-recovery-ticker${className ? ` ${className}` : ''}`} role="note" aria-label={NOTICE}>
      <div className="payment-recovery-ticker__track" aria-hidden="true">
        {[0, 1].map(copy => (
          <span className="payment-recovery-ticker__item" key={copy}>
            <strong>PAYMENT NOTICE</strong>
            <span>{NOTICE}</span>
            <span className="payment-recovery-ticker__separator">✦</span>
          </span>
        ))}
      </div>
    </div>
  );

  return (
    <>
      <div
        className={`payment-recovery-ticker-spacer${isEventsPage ? ' payment-recovery-ticker-spacer--events' : ''}`}
        aria-hidden="true"
      />
      {typeof document !== 'undefined' ? createPortal(ticker, document.body) : null}
    </>
  );
};

export default PaymentRecoveryTicker;
