{{ config(materialized='view', schema='jaffle', alias='orders') }}
select * from {{ ref('xt1_model_that_does_not_exist') }}
