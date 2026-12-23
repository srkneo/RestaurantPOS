import React from 'react';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import {
  faBan, faBookOpen, faBuilding, faCalendarDays, faCartShopping, faCashRegister, faChair, faChartLine, faChevronDown, faChevronLeft, faChevronRight, faCircleCheck, faCircleQuestion, faEye, faGear, faGift, faHeadset,
  faKey, faMagnifyingGlass, faMinus, faPen, faPenToSquare, faPeopleGroup, faPlus, faPrint, faReceipt, faRightFromBracket, faRightLeft, faRotateLeft, faStar, faTags, faTicket, faTrashCan, faTriangleExclamation, faUserGroup, faUserXmark, faUtensils, faXmark,
} from '@fortawesome/free-solid-svg-icons';

// Font Awesome Free icons (icons CC BY 4.0, code MIT), listed on the About page. Only the icons named here are bundled.
const ICONS = {
  ban: faBan,
  'book-open': faBookOpen,
  building: faBuilding,
  'calendar-days': faCalendarDays,
  // ICON1a (Mahesh, 19 Dec 2026): cart mark on a POS tile that is already in the order.
  'cart-shopping': faCartShopping,
  'cash-register': faCashRegister,
  'circle-check': faCircleCheck,
  chair: faChair,
  'chart-line': faChartLine,
  'chevron-down': faChevronDown,
  'chevron-left': faChevronLeft,
  'chevron-right': faChevronRight,
  'circle-question': faCircleQuestion,
  // TBL1 (Mahesh, 13 Dec 2026): see order and print bill on the table view.
  eye: faEye,
  gear: faGear,
  gift: faGift,
  headset: faHeadset,
  key: faKey,
  // KEY3 (22 Dec 2026): Go to a page.
  'magnifying-glass': faMagnifyingGlass,
  minus: faMinus,
  pen: faPen,
  'pen-to-square': faPenToSquare,
  'people-group': faPeopleGroup,
  plus: faPlus,
  print: faPrint,
  receipt: faReceipt,
  'right-from-bracket': faRightFromBracket,
  // MOVE1b: move items to another table.
  'right-left': faRightLeft,
  'rotate-left': faRotateLeft,
  star: faStar,
  tags: faTags,
  ticket: faTicket,
  'trash-can': faTrashCan,
  'triangle-exclamation': faTriangleExclamation,
  'user-group': faUserGroup,
  'user-xmark': faUserXmark,
  utensils: faUtensils,
  xmark: faXmark,
};

// Decorative icon: the button or link around it keeps its own words or aria-label for screen readers.
export default function Icon({ name, className }) {
  const icon = ICONS[name];
  if (!icon) return null;
  return <FontAwesomeIcon icon={icon} className={className} fixedWidth aria-hidden="true" />;
}
