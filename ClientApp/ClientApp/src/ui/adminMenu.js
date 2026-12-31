import { onPhoneAlone } from '../phone/where';

// FIX11: the Admin menu of the header, same entries and order as before. Licence only for the owner and only on a shop PC
// (licenceRequired === true from useLicenceRequired); on the cloud server and while the answer is not known yet it is left out.
export function adminMenuItems(roles, t, licenceRequired) {
  const isOwner = roles.includes('admin');
  const isMenuRole = isOwner || roles.includes('manager');
  return [
    isOwner && { to: '/admin/setup', label: t('nav.setup') },
    isOwner && { to: '/admin/staff', label: t('nav.staff') },
    isOwner && { to: '/admin/store', label: t('nav.store') },
    isOwner && { to: '/admin/settings', label: t('nav.settings') },
    isOwner && { to: '/admin/billing', label: t('nav.billing') },
    isMenuRole && licenceRequired === false && { to: '/admin/subscription', label: t('nav.subscription') },
    isOwner && licenceRequired === true && { to: '/admin/licence', label: t('nav.licence') },
    isOwner && onPhoneAlone() && { to: '/phone/kitchen', label: t('nav.phoneKitchen') },
    isOwner && onPhoneAlone() && { to: '/phone/data', label: t('nav.phoneData') },
    isOwner && onPhoneAlone() && { to: '/phone/licence', label: t('nav.licence') },
    isOwner && { to: '/admin/activity', label: t('nav.activity') },
    isMenuRole && { to: '/account/security', label: t('nav.security') },
    isMenuRole && { to: '/account/feedback', label: t('feed.title') },
  ].filter(Boolean);
}
