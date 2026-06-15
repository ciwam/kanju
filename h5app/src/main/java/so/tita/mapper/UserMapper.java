package so.tita.mapper;

import com.baomidou.mybatisplus.core.mapper.BaseMapper;
import org.apache.ibatis.annotations.Mapper;
import so.tita.entity.User;

@Mapper
public interface UserMapper extends BaseMapper<User> {
}
