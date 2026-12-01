module<const>

struct value_pair_words
	payload: u32
	tag: u32
end

struct closure_record
	header: u32
	gray: u32
	type_id: addr
	capture_count: u32
	prototype: addr
	code: addr
end

return {
	nil_tag = 0,
	false_tag = 1,
	true_tag = 2,
	integer_tag = 3,
	float_tag = 4,
	string_tag = 5,
	table_tag = 6,
	closure_tag = 7,
	thread_tag = 9,
	dead_key_tag = 10,
	code_tag = 12,
	record_tag = 13,
	array_tag = 14,
}
