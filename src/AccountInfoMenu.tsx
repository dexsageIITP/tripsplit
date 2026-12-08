import { UserRound } from 'lucide-react'

export interface AccountInfoMenuProps {
  name: string
  email: string | null | undefined
  upiId?: string | null
  role?: string
}

export default function AccountInfoMenu({ name, email, upiId, role }: AccountInfoMenuProps) {
  return (
    <details className="account-info-menu">
      <summary className="account-info-trigger" aria-label="Show user information" title="User information">
        <UserRound size={17} />
      </summary>
      <div className="account-info-popover">
        <strong>Account Information</strong>
        <dl>
          <dt>Name</dt><dd>{name}</dd>
          <dt>Email</dt><dd>{email || 'Not provided'}</dd>
          {role && <><dt>Trip Role</dt><dd>{role}</dd></>}
          {upiId && <><dt>UPI ID</dt><dd>{upiId}</dd></>}
        </dl>
      </div>
    </details>
  )
}
