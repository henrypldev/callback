import { Link } from '@tanstack/react-router'

import { APP_NAME } from '~/brand'

import { InboxIcon } from './ui/icons'

/** Workspace tile plus the product name. */
export function Brand() {
  return (
    <Link to="/" className="cb-brand">
      <span className="cb-tile cb-tile--sm cb-tile--workspace">
        <InboxIcon />
      </span>
      {APP_NAME}
    </Link>
  )
}
