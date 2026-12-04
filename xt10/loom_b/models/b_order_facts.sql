select o.order_id, o.customer_id, o.amount, o.amount * 2 as amount_x2
from {{ ref('loom_a', 'a_orders') }} o
