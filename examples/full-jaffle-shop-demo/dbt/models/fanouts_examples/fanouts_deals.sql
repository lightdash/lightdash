
select 
    deal_id,
    account_id,
    stage,
    {{ reserved_column('plan') }},
    seats,
    amount,
    {% if target.type == 'fabric' %}CAST(created_date AS DATE){% else %}date(created_date){% endif %} as created_date
from 
    {{ ref('deals_raw') }}
