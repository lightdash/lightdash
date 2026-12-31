{% set payment_methods = ['credit_card', 'coupon', 'bank_transfer', 'gift_card'] %}

with orders as (

    select * from {{ ref('stg_orders') }}

),

payments as (

    select * from {{ ref('stg_payments') }}

),

order_payments as (

    select
        order_id,

        {% for payment_method in payment_methods -%}
        sum(case when payment_method = '{{ payment_method }}' then amount else 0 end) as {{ payment_method }}_amount,
        {% endfor -%}

        sum(amount) as total_amount

    from payments

    group by {{ 'order_id' if target.type == 'fabric' else '1' }}

),

final as (

    select
        -- Athena/Trino: USING joins create unqualified columns, can't reference as table.col
        {% if target.type == 'trino' or target.type == 'athena' %}
        order_id,
        {% else %}
        orders.order_id,
        {% endif %}
        orders.customer_id,
        orders.order_date,
        orders.status,
        {% if target.type == 'fabric' -%}
        CAST(case when status = 'completed' then 1 else 0 end AS BIT) AS is_completed,
        {%- else -%}
        case when status = 'completed' then TRUE else FALSE end AS is_completed,
        {%- endif %}
        orders.order_source,
        orders.shipping_method,
        orders.promo_code,
        orders.order_priority,
        orders.estimated_delivery_days,
        orders.shipping_cost,
        orders.tax_rate,
        orders.currency,
        orders.fulfillment_center,
        orders.order_notes,

        {% for payment_method in payment_methods -%}

        order_payments.{{ payment_method }}_amount,

        {% endfor -%}

        order_payments.total_amount as amount

    from orders

    left join order_payments {{ 'on order_payments.order_id = orders.order_id' if target.type == 'fabric' else 'using (order_id)' }}

)

select * from final
