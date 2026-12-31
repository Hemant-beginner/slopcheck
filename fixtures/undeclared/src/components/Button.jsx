import React from 'react';
import { helper } from '@components/helper';

export function Button() {
  return <button onClick={() => import('lodash')}>{helper()}</button>;
}
