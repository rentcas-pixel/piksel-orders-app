import { NextResponse, type NextRequest } from 'next/server';
import { guardAdminFinanceApi, updateMainAppSession, updateSupabaseSession } from '@/lib/supabase/middleware';
import {
  AGENCY_PORTAL_BASE,
  isAgencyPortalPath,
  isAgencyPublicHost,
} from '@/lib/agency-portal-paths';
import { extractGoCampaignToken, isGoPublicHost } from '@/lib/go-campaign-paths';
import { isPlaySandboxHost, shouldBlockPlaySandboxOnHost } from '@/lib/play-sandbox-paths';

function isAdminFinanceApiPath(pathname: string): boolean {
  return (
    pathname.startsWith('/api/email') ||
    pathname.startsWith('/api/ocr/received-invoice') ||
    pathname.startsWith('/api/received-invoices')
  );
}

function rewriteToSkaiciuokleCampaign(request: NextRequest, token: string) {
  const rewriteUrl = request.nextUrl.clone();
  rewriteUrl.pathname = '/skaiciuokle/index.html';
  rewriteUrl.searchParams.set('campaign', token);
  return NextResponse.rewrite(rewriteUrl);
}

export async function middleware(request: NextRequest) {
  const host = request.headers.get('host') ?? '';
  const { pathname } = request.nextUrl;

  if (pathname === '/favicon.ico' || pathname === '/favicon.svg') {
    const playIcon = isPlaySandboxHost(host);
    if (playIcon || pathname === '/favicon.ico') {
      const rewriteUrl = request.nextUrl.clone();
      rewriteUrl.pathname = playIcon ? '/favicon-play.svg' : '/favicon.svg';
      return NextResponse.rewrite(rewriteUrl);
    }
  }

  if (pathname === '/skaiciuokle' || pathname === '/skaiciuokle/') {
    const rewriteUrl = request.nextUrl.clone();
    rewriteUrl.pathname = '/skaiciuokle/index.html';
    return NextResponse.rewrite(rewriteUrl);
  }

  if (shouldBlockPlaySandboxOnHost(host, pathname)) {
    const redirectUrl = request.nextUrl.clone();
    redirectUrl.pathname = '/';
    redirectUrl.search = '';
    return NextResponse.redirect(redirectUrl);
  }

  // go.piksel.lt/{token} → skaičiuoklė viešame režime
  if (isGoPublicHost(host)) {
    if (pathname.startsWith('/skaiciuokle') || pathname.startsWith('/_next') || pathname.startsWith('/api')) {
      return NextResponse.next();
    }
    const token = extractGoCampaignToken(pathname);
    if (token) return rewriteToSkaiciuokleCampaign(request, token);
    if (pathname === '/' || pathname === '') {
      const rewriteUrl = request.nextUrl.clone();
      rewriteUrl.pathname = '/skaiciuokle/index.html';
      return NextResponse.rewrite(rewriteUrl);
    }
    return NextResponse.next();
  }

  // Local / hub: /{token} arba /campaign/{token} → skaiciuoklė (dev + suderinamumas)
  const localToken = extractGoCampaignToken(pathname);
  if (localToken && !pathname.startsWith('/skaiciuokle')) {
    return rewriteToSkaiciuokleCampaign(request, localToken);
  }

  if (isAdminFinanceApiPath(pathname) && !isAgencyPublicHost(host)) {
    const denied = await guardAdminFinanceApi(request);
    if (denied) return denied;
  }

  // Senas kelias /agency/* → /piksel/agency/*
  if (pathname === '/agency' || pathname.startsWith('/agency/')) {
    const redirectUrl = request.nextUrl.clone();
    redirectUrl.pathname = `${AGENCY_PORTAL_BASE}${pathname.slice('/agency'.length)}`;
    return NextResponse.redirect(redirectUrl);
  }

  // agency.piksel.lt — švarūs URL (/login, /)
  if (isAgencyPublicHost(host)) {
    if (pathname.startsWith(AGENCY_PORTAL_BASE)) {
      const suffix = pathname.slice(AGENCY_PORTAL_BASE.length);
      const redirectUrl = request.nextUrl.clone();
      redirectUrl.pathname = suffix === '/login' || suffix === '' ? (suffix || '/') : '/';
      if (redirectUrl.pathname !== pathname) {
        return NextResponse.redirect(redirectUrl);
      }
    }

    if (pathname === '/login') {
      return updateSupabaseSession(
        request,
        { loginPath: '/login', isAgencyLogin: true, isAgencyRoute: true },
        '/piksel/agency/login'
      );
    }

    if (pathname === '/') {
      return updateSupabaseSession(
        request,
        { loginPath: '/login', isAgencyLogin: false, isAgencyRoute: true },
        '/piksel/agency'
      );
    }

    if (pathname.startsWith('/api')) {
      return NextResponse.next();
    }

    return NextResponse.next();
  }

  if (isAgencyPortalPath(pathname)) {
    return updateSupabaseSession(request);
  }

  if (pathname === '/' || pathname === '/login') {
    return updateMainAppSession(request);
  }

  return NextResponse.next();
}

export const config = {
  matcher: [
    '/',
    '/login',
    '/agency',
    '/agency/:path*',
    '/piksel/agency',
    '/piksel/agency/:path*',
    '/inbox',
    '/inbox/:path*',
    '/test-orders',
    '/test-orders/:path*',
    '/test-pocketbase',
    '/devices',
    '/devices/:path*',
    '/media',
    '/media/:path*',
    '/monitoring',
    '/katalogas',
    '/calculator',
    '/api/ocr/:path*',
    '/api/received-invoices/:path*',
    '/api/email/:path*',
    '/campaign/:token*',
    '/skaiciuokle',
    '/skaiciuokle/:path*',
    '/favicon.ico',
    '/favicon.svg',
    '/:token',
  ],
};
