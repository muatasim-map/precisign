import React from 'react';

export function MacbookReveal() {
  return <div className="launch-device" aria-hidden="true">
    <div className="launch-device-deck"><span /></div>
    <div className="launch-device-lid">
      <span className="launch-device-camera" />
      <img src={`${import.meta.env.BASE_URL}media/workspace.webp`} alt="" width="1320" height="917" />
    </div>
    <div className="launch-device-edge" />
  </div>;
}
