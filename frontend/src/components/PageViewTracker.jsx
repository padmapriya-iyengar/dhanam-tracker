import { useEffect } from 'react';
import { useLocation } from 'react-router-dom';
import { analyticsApi } from '../services/api';

export default function PageViewTracker() {
  const { pathname } = useLocation();

  useEffect(() => {
    analyticsApi.recordPageView(pathname).catch(() => {});
  }, [pathname]);

  return null;
}
