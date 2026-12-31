
with customers as (

    select * from {{ ref('stg_customers') }}

),

orders as (

    select * from {{ ref('stg_orders') }}

),

payments as (

    select * from {{ ref('stg_payments') }}

),

customer_orders as (

    select
        customer_id,

        min(order_date) as first_order,
        max(order_date) as most_recent_order,
        count(order_id) as number_of_orders
    from orders

    group by {{ 'customer_id' if target.type == 'fabric' else '1' }}

),

customer_orders_latest AS (
  SELECT
  customer_id,
  MAX(most_recent_order) OVER(PARTITION BY NULL) AS latest_order -- getting the latest order date from all customers

  FROM customer_orders
),

customer_payments as (

    select
        orders.customer_id,
        sum(amount) as total_amount

    from payments

    {# T-SQL has no JOIN ... USING and cannot group by position -#}
    left join orders {{ 'on orders.order_id = payments.order_id' if target.type == 'fabric' else 'using (order_id)' }}

    group by {{ 'orders.customer_id' if target.type == 'fabric' else '1' }}

),

final as (

    select
        -- Athena/Trino: USING joins create unqualified columns, can't reference as table.col
        {% if target.type == 'trino' or target.type == 'athena' %}
        customer_id,
        {% else %}
        customers.customer_id as customer_id,
        {% endif %}
        customers.first_name,
        customers.last_name,
        30 as age, -- fixed age is filtered using required_attributes on schema.yml
        customers.created,
        customer_orders.first_order,
        customer_orders.most_recent_order,
        customer_orders.number_of_orders,
        customer_payments.total_amount as customer_lifetime_value,
        {{ date_diff_days('customer_orders.first_order', 'customers.created') }} AS days_between_created_and_first_order,
        {{ timestamp_diff_days('customer_orders.most_recent_order', 'customer_orders_latest.latest_order') }} AS days_since_last_order

    from customers

    left join customer_orders {{ 'on customer_orders.customer_id = customers.customer_id' if target.type == 'fabric' else 'using (customer_id)' }}

    left join customer_payments {{ 'on customer_payments.customer_id = customers.customer_id' if target.type == 'fabric' else 'using (customer_id)' }}

    LEFT JOIN customer_orders_latest {{ 'ON customer_orders_latest.customer_id = customers.customer_id' if target.type == 'fabric' else 'USING(customer_id)' }}

)

select * from final
