type Table<Row extends Record<string, unknown>> = {
  Row: Row
  Insert: Partial<Row>
  Update: Partial<Row>
  Relationships: []
}

export type ProfileRow = {
  id: string
  full_name: string
  created_at: string
}

export type ProfileUpiIdRow = {
  user_id: string
  upi_id: string
}

export type TripRow = {
  id: string
  name: string
  origin: string
  destination: string
  starts_on: string
  ends_on: string
  currency: string
  status: 'active' | 'closed'
  closed_at: string | null
  join_code: string
  created_by: string
  created_at: string
}

export type TripMemberRow = {
  trip_id: string
  user_id: string
  role: 'admin' | 'member'
  joined_at: string
  active_from: string
  active_until: string | null
  left_at: string | null
  last_left_at: string | null
}

export type JoinRequestRow = {
  id: string
  trip_id: string
  user_id: string
  status: 'pending' | 'approved' | 'rejected'
  requested_at: string
  reviewed_at: string | null
  reviewed_by: string | null
}

export type TripStopRow = {
  id: string
  trip_id: string
  position: number
  kind: 'origin' | 'intermediate' | 'destination'
  city: string
  detail: string
  visit_date: string
  transport: string
  duration: string
  arrival_at: string | null
  departure_at: string | null
  stay_duration: string
  travel_mode: string
  icon: string
  latitude: number | null
  longitude: number | null
  created_at: string
}

export type TripExpenseRow = {
  id: string
  trip_id: string
  title: string
  amount_minor: number
  paid_by_user_id: string
  spent_on: string
  category: string
  is_fixed: boolean
  split_type: 'equal' | 'exact'
  created_by: string
  created_at: string
}

export type ExpenseSplitRow = {
  expense_id: string
  user_id: string
  share_minor: number
}

export type TripPaymentRow = {
  id: string
  trip_id: string
  payer_user_id: string
  payee_user_id: string
  amount_minor: number
  status: 'pending' | 'confirmed' | 'declined'
  created_at: string
  responded_at: string | null
}

export interface Database {
  public: {
    Tables: {
      profiles: Table<ProfileRow>
      profile_upi_ids: Table<ProfileUpiIdRow>
      trips: Table<TripRow>
      trip_members: Table<TripMemberRow>
      trip_join_requests: Table<JoinRequestRow>
      trip_stops: Table<TripStopRow>
      trip_expenses: Table<TripExpenseRow>
      trip_expense_splits: Table<ExpenseSplitRow>
      trip_payments: Table<TripPaymentRow>
    }
    Views: Record<string, never>
    Functions: {
      create_trip: {
        Args: { p_name: string; p_origin: string; p_destination: string; p_starts_on: string; p_ends_on: string; p_currency: string }
        Returns: string
      }
      delete_trip: { Args: { p_trip_id: string }; Returns: undefined }
      update_trip_settings: {
        Args: { p_trip_id: string; p_name: string; p_origin: string; p_destination: string; p_starts_on: string; p_ends_on: string; p_currency: string }
        Returns: undefined
      }
      set_trip_member_active_until: { Args: { p_trip_id: string; p_user_id: string; p_active_until: string | null }; Returns: undefined }
      leave_trip: { Args: { p_trip_id: string }; Returns: undefined }
      close_trip: { Args: { p_trip_id: string }; Returns: undefined }
      request_to_join: { Args: { p_join_code: string }; Returns: string }
      review_join_request: { Args: { p_request_id: string; p_approve: boolean }; Returns: undefined }
      add_trip_stop: {
        Args: {
          p_trip_id: string
          p_before_stop_id: string | null
          p_city: string
          p_detail: string
          p_arrival_at: string | null
          p_departure_at: string | null
          p_stay_duration: string
          p_travel_mode: string
          p_latitude: number | null
          p_longitude: number | null
        }
        Returns: string
      }
      update_trip_stop: {
        Args: {
          p_stop_id: string
          p_city: string
          p_detail: string
          p_arrival_at: string | null
          p_departure_at: string | null
          p_stay_duration: string
          p_travel_mode: string
          p_latitude: number | null
          p_longitude: number | null
        }
        Returns: undefined
      }
      delete_trip_stop: { Args: { p_stop_id: string }; Returns: undefined }
      reorder_trip_stops: { Args: { p_trip_id: string; p_stop_ids: string[] }; Returns: undefined }
      create_trip_expense: {
        Args: {
          p_trip_id: string
          p_title: string
          p_amount_minor: number
          p_paid_by_user_id: string
          p_spent_on: string
          p_category: string
          p_splits: { user_id: string; share_minor: number }[]
          p_is_fixed: boolean
          p_split_type: 'equal' | 'exact'
        }
        Returns: string
      }
      create_trip_payment: {
        Args: { p_trip_id: string; p_payee_user_id: string; p_amount_minor: number }
        Returns: string
      }
      record_received_trip_payment: {
        Args: { p_trip_id: string; p_payer_user_id: string; p_amount_minor: number }
        Returns: string
      }
      respond_to_trip_payment: {
        Args: { p_payment_id: string; p_confirm: boolean }
        Returns: undefined
      }
    }
    Enums: Record<string, never>
    CompositeTypes: Record<string, never>
  }
}
