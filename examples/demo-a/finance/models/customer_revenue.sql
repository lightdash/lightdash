{{ config(materialized='view', schema='jaffle', alias='customer_order_payments') }}
select customer_id, order_id, payment_amount from jaffle.customer_order_payments
