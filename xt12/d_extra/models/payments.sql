{{ config(materialized='view', schema='jaffle', alias='payments') }}
select payment_id, order_id, payment_method, amount from jaffle.payments
